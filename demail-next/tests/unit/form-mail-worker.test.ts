import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runFormsTick } from "@/lib/forms/run";
import { MailAuthError } from "@/lib/mail/credentials";
import { workflowDb } from "./workflow-db";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/forms/token", () => ({ signConfirmToken: (id: string) => "signed-" + id }));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://app.example.org/" }) }));
vi.mock("@/lib/mail/send", () => ({ sendThrough: send }));

let db: ReturnType<typeof workflowDb>;
const now = Date.parse("2026-03-01T10:00:00Z");
const job = { id:"job", organization_id:"org", form_id:"form", submission_id:"sub", confirmation_id:"token",
  created_at:new Date(now).toISOString(), kind:"confirm", attempts:1, next_attempt_at:new Date(now+600000).toISOString() };
const form = { id:"form", name:"Signup", mail_mailbox_id:"box", double_opt_in:true, notify_enabled:true };
const mailbox = { id:"box", email:"sender@example.org", from_name:"Team", status:"active", daily_limit:10 };
const submission = { id:"sub", contact_id:"contact", answers:{ accepted:true, count:5, name:"Ana" } };
const patch = () => db.all("PATCH:form_mail_jobs")[0].body;
beforeEach(() => {
  vi.spyOn(Date,"now").mockReturnValue(now);
  send.mockReset().mockResolvedValue({ok:true});
  db = workflowDb();
  Object.assign(db.rows,{
    "PATCH:form_mail_jobs":[{id:job.id}], "POST:claim_form_mail":[job], "GET:forms":[form], "GET:mailboxes":[mailbox],
    "GET:form_submissions":[submission], "GET:contacts":[{id:"contact",email:"visitor@example.org"}],
    "GET:form_confirmations":[{id:"token",expires_at:"2026-03-02"}], "POST:count_sent_today":0,
  });
});
afterEach(() => { vi.restoreAllMocks(); });

test("confirmation goes to the visitor with a stable retry key and one-use link",async()=>{
  expect(await runFormsTick()).toMatchObject({claimed:1,sent:1});
  expect(send.mock.calls[0][2]).toMatchObject({to:"visitor@example.org",from:"Team <sender@example.org>",plain:true,
    idempotencyKey:"form-mail-job",text:expect.stringContaining("https://app.example.org/f/confirm/signed-token")});
  expect(patch()).toMatchObject({status:"sent",last_error:null});
  expect(Object.fromEntries(db.all("PATCH:form_mail_jobs")[0].query)).toMatchObject({id:"eq.job",organization_id:"eq.org"});
});

test("notification recipients must still be members of the selected form",async()=>{
  db.rows["POST:claim_form_mail"] = [{...job,kind:"notify",recipient_user_id:"member"}];
  expect(await runFormsTick()).toMatchObject({skipped:1});
  expect(send).not.toHaveBeenCalled();
  db.rows["GET:form_notify_recipients"] = [{user_id:"member"}];
  db.rows["GET:forms"]=[{...form,fields:[{key:"email",type:"email",maps_to:"email",required:true,label:"Email"}]}];
  db.rows["GET:form_files"] = [{original_name:"note.txt",content_type:"text/plain"}];
  vi.spyOn(db.client.auth.admin,"getUserById").mockResolvedValue({data:{user:{
    id:"member",email:"member@example.org",app_metadata:{},user_metadata:{},aud:"authenticated",created_at:job.created_at,
  }},error:null});
  expect(await runFormsTick()).toMatchObject({sent:1});
  const mail = send.mock.calls[0][2];
  expect(mail).toMatchObject({to:"member@example.org",plain:true});
  expect(mail.text).toContain("accepted: Yes");
  expect(mail.text).toContain("/app/forms/form/submissions");
  expect(mail.text).toContain("File:");
  expect(Object.fromEntries(db.all("GET:form_notify_recipients")[0].query)).toMatchObject({organization_id:"eq.org",user_id:"eq.member",form_id:"eq.form"});
});

test.each(["forms","mailboxes","contacts","form_submissions","form_confirmations"])("missing %s never triggers mail",async table=>{
  db.rows["GET:"+table]=[];
  expect(await runFormsTick()).toMatchObject({skipped:1});
  expect(send).not.toHaveBeenCalled();
});

test("expired confirmations, stale submissions and disabled mail are skipped",async()=>{
  db.rows["GET:form_confirmations"]=[{id:"token",expires_at:"2026-02-01"}];
  db.rows["POST:claim_form_mail"]=[job,{...job,created_at:"2026-01-01"},{...job,kind:"notify"}];
  expect(await runFormsTick()).toMatchObject({skipped:3});
  db.rows["GET:forms"]=[{...form,mail_mailbox_id:null}];
  expect(await runFormsTick()).toMatchObject({skipped:3});
  expect(send).not.toHaveBeenCalled();
});

test.each(["POST:count_sent_today","HEAD:form_mail_jobs"])("defers on unavailable usage from %s",async key=>{
  db.failures.add(key);
  expect(await runFormsTick()).toMatchObject({deferred:1,sent:0});
  expect(patch()).toEqual({attempts:0,next_attempt_at:new Date(now+300000).toISOString(),last_error:"Could not verify mailbox usage"});
  expect(send).not.toHaveBeenCalled();
});

test("refuses malformed counts and enforces combined usage at the cap",async()=>{
  db.rows["HEAD:form_mail_jobs"]=[{}];
  for(const count of [9,-1,0.5,"0"]) {
    db.rows["POST:count_sent_today"]=count;
    expect(await runFormsTick()).toMatchObject({deferred:1});
  }
  expect(patch().last_error).toBe("Mailbox daily limit reached");
  expect(send).not.toHaveBeenCalled();
  db.rows["POST:count_sent_today"]=8;
  expect(await runFormsTick()).toMatchObject({sent:1});
});

test("retries transient errors, caps attempts and defers disconnected senders",async()=>{
  const failure={ok:false,retryable:true,message:"busy",retryAfterMs:12000};
  send.mockResolvedValueOnce(failure).mockResolvedValueOnce(failure).mockRejectedValueOnce(new MailAuthError());
  db.rows["POST:claim_form_mail"]=[job,{...job,attempts:5},job];
  expect(await runFormsTick()).toMatchObject({deferred:2,failed:1});
  expect(db.all("PATCH:form_mail_jobs").map(c=>c.body)).toMatchObject([
    {next_attempt_at:new Date(now+12000).toISOString()}, {status:"failed"}, {last_error:"Reconnect the sender mailbox"},
  ]);
  db.rows["GET:mailboxes"]=[{...mailbox,status:"paused"}];
  expect(await runFormsTick()).toMatchObject({deferred:3});
  expect(send).toHaveBeenCalledTimes(3);
});

test("removes file queue entries only after storage succeeds and surfaces claim failures",async()=>{
  db.rows["GET:form_file_deletions"]=[{id:"one",storage_path:"org/one"}];
  db.rows["POST:claim_form_mail"]=[];
  const remove=vi.fn().mockResolvedValueOnce({error:true}).mockResolvedValue({error:null});
  vi.spyOn(db.client.storage,"from").mockReturnValue({remove} as unknown as ReturnType<typeof db.client.storage.from>);
  expect(await runFormsTick()).toMatchObject({files_removed:0});
  expect(db.all("DELETE:form_file_deletions")).toHaveLength(0);
  expect(await runFormsTick()).toMatchObject({files_removed:1});
  expect(remove).toHaveBeenCalledWith(["org/one"]);
  expect(db.all("DELETE:form_file_deletions")).toHaveLength(1);
  db.failures.add("POST:claim_form_mail");
  await expect(runFormsTick()).rejects.toThrow("claim_form_mail failed");
});

test("rechecks the workspace cap between leased jobs and preserves previous delivery attempts",async()=>{
  db.rows["GET:mailboxes"]=[{...mailbox,daily_limit:500}];
  db.rows["POST:claim_form_mail"]=[job,{...job,id:"second",attempts:4}];
  db.rows["HEAD:form_mail_jobs"]=Array(199).fill({});
  send.mockImplementationOnce(async()=>{
    db.rows["PATCH:form_mail_jobs"]=[{id:"second"}];
    db.rows["HEAD:form_mail_jobs"]=Array(200).fill({});
    return {ok:true};
  });
  expect(await runFormsTick()).toMatchObject({sent:1,deferred:1});
  expect(send).toHaveBeenCalledTimes(1);
  const refund=db.all("PATCH:form_mail_jobs")[1];
  expect(refund.body).toMatchObject({attempts:3,last_error:"Workspace form mail limit reached"});
  expect(Object.fromEntries(refund.query)).toMatchObject({
    id:"eq.second",organization_id:"eq.org",status:"eq.pending",next_attempt_at:"eq."+job.next_attempt_at,
  });
});

test("failed or expired leases never count as successful deferrals",async()=>{
  db.failures.add("POST:count_sent_today");
  db.rows["PATCH:form_mail_jobs"]=[];
  expect(await runFormsTick()).toMatchObject({failed:1,deferred:0});
  db.failures.add("PATCH:form_mail_jobs");
  expect(await runFormsTick()).toMatchObject({failed:1,deferred:0});
  expect(send).not.toHaveBeenCalled();
});

test("honors disabled options and missing recipient email after the job was queued",async()=>{
  db.rows["GET:forms"]=[{...form,double_opt_in:false,notify_enabled:false}];
  const notify={...job,kind:"notify",recipient_user_id:"member"};
  db.rows["POST:claim_form_mail"]=[job,notify];
  expect(await runFormsTick()).toMatchObject({skipped:2});
  db.rows["GET:forms"]=[form];
  db.rows["GET:form_notify_recipients"]=[{user_id:"member"}];
  db.rows["POST:claim_form_mail"]=[notify];
  vi.spyOn(db.client.auth.admin,"getUserById").mockResolvedValue({data:{user:{
    id:"member",app_metadata:{},user_metadata:{},aud:"authenticated",created_at:job.created_at,
  }},error:null});
  expect(await runFormsTick()).toMatchObject({skipped:1});
  expect(send).not.toHaveBeenCalled();
});

test("handles an absent outbox before migration and propagates unexpected sender errors",async()=>{
  db.errorCodes.set("POST:claim_form_mail","PGRST202");
  expect(await runFormsTick()).toMatchObject({claimed:0});
  db.errorCodes.clear();
  send.mockRejectedValueOnce(Error("unexpected"));
  await expect(runFormsTick()).rejects.toThrow("unexpected");
});

test("empty claims, missing confirmations and untitled senders are handled explicitly",async()=>{
  db.rows["POST:claim_form_mail"]=null;
  expect(await runFormsTick()).toMatchObject({claimed:0});
  db.rows["POST:claim_form_mail"]=[{...job,confirmation_id:null},job];
  db.rows["GET:forms"]=[{...form,name:""}];
  db.rows["GET:mailboxes"]=[{...mailbox,from_name:""}];
  send.mockResolvedValueOnce({ok:false,retryable:true,message:"busy"});
  expect(await runFormsTick()).toMatchObject({skipped:1,deferred:1});
  expect(send.mock.calls[0][2]).toMatchObject({from:mailbox.email,subject:expect.stringContaining("our form")});
  expect(db.all("PATCH:form_mail_jobs")[1].body.next_attempt_at).toBe(new Date(now+300000).toISOString());
});

test("notification text reflects confirmed or disabled opt-in even without answers or files",async()=>{
  db.rows["POST:claim_form_mail"]=[{...job,kind:"notify",recipient_user_id:"member"}];
  db.rows["GET:form_notify_recipients"]=[{user_id:"member"}];
  db.rows["GET:form_submissions"]=[{...submission,answers:null,optin_confirmed_at:job.created_at}];
  db.failures.add("GET:form_files");
  vi.spyOn(db.client.auth.admin,"getUserById").mockResolvedValue({data:{user:{
    id:"member",email:"member@example.org",app_metadata:{},user_metadata:{},aud:"authenticated",created_at:job.created_at,
  }},error:null});
  await runFormsTick();
  db.rows["GET:forms"]=[{...form,double_opt_in:false}];
  await runFormsTick();
  expect(send.mock.calls[0][2].text).toContain("Double opt-in: Confirmed");
  expect(send.mock.calls[1][2].text).toContain("Double opt-in: Not used");
});
