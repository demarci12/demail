import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as settings from "@/app/app/settings/crm/booking-actions";
import * as meetings from "@/app/app/deals/meetings/actions";
import { parseCal, parseCalendly, verifyCal, verifyCalendly, applyBookingEvent, bookingWebhookUrl, type BookingEvent } from "@/lib/booking";
import { workflowDb, id, other, form } from "./workflow-db";

const api=vi.hoisted(()=>({recordAudit:vi.fn()}));
vi.mock("@/lib/org",()=>({getOrgContext:()=>db.ctx}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>db.client}));
vi.mock("@/lib/i18n/server",()=>({getT:()=> (key:string)=>key}));
vi.mock("@/lib/env",()=>({publicEnv:()=>({NEXT_PUBLIC_APP_URL:"https://app.example.org"})}));
vi.mock("@/lib/audit",()=>api);
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(decodeURIComponent(url));}}));
let db:ReturnType<typeof workflowDb>;
const back=(promise:Promise<unknown>,message:string)=>expect(promise).rejects.toThrow(message);
const request=vi.fn();
const pat="fixture-for-booking-tests-only";
const connect=()=>settings.connectCalendly(form({token:pat}));
const profile=()=>Response.json({resource:{uri:"user",current_organization:"org"}});
const cal=()=>form({provider:"cal"});
const stamp="2026-03-15T10:00:00.000Z";
const meeting=(fields:Record<string,string>={})=>form({starts_at:stamp,title:"Demo",invitee_email:"ANA@example.org",...fields});
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubGlobal("fetch",request);
  db=workflowDb();
});
afterEach(()=>{vi.unstubAllGlobals();});

test("only managers can connect, rotate and remove booking credentials",async()=>{
  db.ctx.canManage=false;
  await back(connect(),"onlyManagers");
  expect(request).not.toHaveBeenCalled();
  db.ctx.canManage=true;
  await back(settings.connectCal(),"calConnected");
  const created=db.all("POST:booking_integrations")[0].body;
  expect(created).toMatchObject({organization_id:"org",provider:"cal",created_by:"actor",enabled:true});
  await back(settings.rotateBooking(form({provider:"calendly"})),"saveFailed");
  await back(settings.rotateBooking(cal()),"saveFailed");
  db.rows["PATCH:booking_integrations"]=[{id}];
  await back(settings.rotateBooking(cal()),"bk.rotated");
  const patch=db.all("PATCH:booking_integrations")[1];
  expect(patch.body.token).not.toBe(created.token);
  expect(patch.body.signing_secret).not.toBe(created.signing_secret);
  expect(patch.query.get("organization_id")).toBe("eq.org");
  await back(settings.disconnectBooking(form()),"saveFailed");
  await back(settings.disconnectBooking(cal()),"bk.disconnected");
  db.failures.add("DELETE:booking_integrations");
  db.failures.add("POST:booking_integrations");
  await back(settings.disconnectBooking(cal()),"saveFailed");
  await back(settings.connectCal(),"saveFailed");
  expect(api.recordAudit).toHaveBeenCalledTimes(3);
});

test("rotates the matching Calendly callback and keeps the personal access token out of storage and audit",async()=>{
  const callback_url=bookingWebhookUrl("calendly","old");
  db.rows["GET:booking_integrations"]=[{token:"old"}];
  request.mockResolvedValueOnce(profile()).mockResolvedValueOnce(new Response(null,{status:201}))
    .mockResolvedValueOnce(Response.json({collection:[
      {callback_url,uri:"https://unrelated.example.org/hook"},
      {callback_url:"other",uri:"https://api.calendly.com/leave"},
      {callback_url,uri:"https://api.calendly.com/webhook_subscriptions/old"},
    ]})).mockResolvedValueOnce(new Response(null,{status:204}));
  await back(connect(),"calendlyConnected");
  const saved=db.all("POST:booking_integrations")[0].body;
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({url:bookingWebhookUrl("calendly",String(saved.token)),
    signing_key:saved.signing_secret,scope:"user",events:["invitee.created","invitee.canceled"]});
  expect(request).toHaveBeenCalledTimes(4);
  expect(request).toHaveBeenLastCalledWith("https://api.calendly.com/webhook_subscriptions/old",expect.objectContaining({method:"DELETE"}));
  expect(JSON.stringify([db.calls,api.recordAudit.mock.calls])).not.toContain(pat);
  expect(api.recordAudit.mock.calls[0][0].action).toBe("booking.rotated");
});

test("reports invalid credentials, network errors, plan restrictions and rejected writes",async()=>{
  await back(settings.connectCalendly(form()),"TokenBad");
  request.mockRejectedValueOnce(Error()).mockResolvedValueOnce(new Response(null,{status:401})).mockResolvedValueOnce(Response.json({}));
  await back(connect(),"calendlyDown");
  await back(connect(),"TokenBad");
  await back(connect(),"TokenBad");
  request.mockResolvedValueOnce(profile()).mockRejectedValueOnce(Error());
  await back(connect(),"calendlyDown");
  for(const status of [403,500,201]){
    db.failures.add("POST:booking_integrations");
    request.mockResolvedValueOnce(profile()).mockResolvedValueOnce(new Response(null,{status}));
    await back(connect(),status===403?"calendlyPlan":status===500?"calendlyRefused":"saveFailed");
  }
  expect(api.recordAudit).not.toHaveBeenCalled();
});

test("creates contact-linked meetings, tracks rescheduling and preserves completed outcomes",async()=>{
  db.rows["POST:meetings"]=[{id}];
  db.rows["GET:contacts"]=[{id:other}];
  await back(meetings.createMeeting(meeting()),"msg=created");
  expect(db.all("POST:meetings")[0].body).toMatchObject({organization_id:"org",created_by:"actor",contact_id:other,
    invitee_email:"ana@example.org",ends_at:"2026-03-15T10:30:00.000Z"});
  await back(meetings.createMeeting(meeting({deal_id:other})),"mt.created");
  for(const status of ["booked","completed"]){
    db.rows["GET:meetings"]=[{id,status,starts_at:"2025-01-01"}];
    await back(meetings.updateMeeting(id,meeting()),"msg=saved");
  }
  const [moved,completed]=db.all("PATCH:meetings");
  expect(moved.body.status).toBe("rescheduled");
  expect(completed.body).not.toHaveProperty("status");
  await back(meetings.setMeetingStatus(id,"canceled",form({reason:"Away"})),"msg=status");
  expect(db.all("PATCH:meetings")[2].body).toEqual({status:"canceled",canceled_reason:"Away"});
  await back(meetings.setMeetingStatus(id,"completed",form({next:"list"})),"/app/deals/meetings");
  await back(meetings.deleteMeeting(id),"msg=deleted");
  expect(db.all("DELETE:meetings")[0].query.get("organization_id")).toBe("eq.org");
});

test("validates meeting inputs, workspace permissions and failed references",async()=>{
  db.ctx.canWrite=false;
  await back(meetings.createMeeting(meeting()),"error=viewer");
  db.ctx.canWrite=true;
  await back(meetings.createMeeting(form()),"error=title");
  await back(meetings.createMeeting(meeting({starts_at:"1999"})),"error=start");
  await back(meetings.createMeeting(meeting({join_url:"http://example.org"})),"error=url");
  await back(meetings.updateMeeting(id,meeting({invitee_email:"bad"})),"error=email");
  await back(meetings.updateMeeting(id,meeting()),"/app/deals/meetings");
  db.rows["GET:meetings"]=[{id,status:"booked"}];
  for(const method of ["POST","PATCH","DELETE"]) db.failures.add(method+":meetings");
  await back(meetings.createMeeting(meeting()),"error=refs");
  await back(meetings.updateMeeting(id,meeting()),"error=refs");
  await back(meetings.setMeetingStatus(id,"no_show",form()),"error=save");
  await back(meetings.deleteMeeting(id),"error=save");
  expect(api.recordAudit).not.toHaveBeenCalled();
});

const event:BookingEvent={kind:"created",id:"new",otherId:null,title:"Demo",startsAt:stamp,endsAt:null,
  email:"a@example.org",name:"Ana",joinUrl:"https://example.org",location:"Room",reason:null};
const apply=(patch:Partial<BookingEvent>)=>applyBookingEvent(db.client,"org","calendly",{...event,...patch});
test("webhook delivery links deals and protects completed meetings from cancellation",async()=>{
  db.rows["GET:contacts"]=[{id}];
  db.rows["GET:deals"]=[{id:other}];
  expect(await apply({})).toBe("ok");
  expect(db.all("POST:meetings")[0].body).toMatchObject({contact_id:id,deal_id:other,status:"booked",external_event_id:"new"});
  db.rows["GET:meetings"]=[{id,status:"completed",contact_id:id}];
  expect(await apply({kind:"canceled"})).toBe("ok");
  expect(db.all("PATCH:meetings")).toHaveLength(0);
  expect(await apply({kind:"rescheduled"})).toBe("ok");
  expect(db.all("PATCH:meetings")[0].body).not.toHaveProperty("status");
  db.rows["GET:meetings"]=[{id,status:"booked"}];
  await apply({kind:"canceled",reason:"Away"});
  expect(db.all("PATCH:meetings")[1].body).toMatchObject({status:"canceled",canceled_reason:"Away"});
  db.failures.add("PATCH:meetings");
  expect(await apply({kind:"rescheduled"})).toBe("error");
});

test("ignores incomplete bookings and reports insert failure",async()=>{
  expect(await apply({startsAt:null})).toBe("ok");
  expect(await apply({kind:"moved"})).toBe("ok");
  expect(db.all("POST:meetings")).toHaveLength(0);
  db.failures.add("POST:meetings");
  expect(await apply({kind:"rescheduled",email:null})).toBe("error");
});

test("Calendly cleanup is best effort after a successful subscription",async()=>{
  for(const cleanup of [null,new Response(null,{status:403}),Response.json({})]){
    db.rows["GET:booking_integrations"]=cleanup?[{token:"old"}]:[];
    request.mockResolvedValueOnce(profile()).mockResolvedValueOnce(new Response(null,{status:201}));
    if(cleanup) request.mockResolvedValueOnce(cleanup);
    await back(connect(),"calendlyConnected");
  }
  expect(api.recordAudit.mock.calls.map(([item])=>item.action)).toEqual(["booking.connected","booking.rotated","booking.rotated"]);
});

test("invalid meeting IDs redirect before writes, and non-reference failures report save errors",async()=>{
  const list="/app/deals/meetings";
  await back(meetings.updateMeeting("bad",form()),list);
  await back(meetings.deleteMeeting("bad"),list);
  await back(meetings.setMeetingStatus("bad","booked",form()),list);
  await back(meetings.createMeeting(form({back:list+"/new?deal=1",title:"Meeting"})),"&error=start");
  expect(db.calls).toHaveLength(0);
  await back(meetings.createMeeting(form({title:"Meeting",starts_at:stamp,duration:"45"})),"error=save");
  expect(db.all("POST:meetings")[0].body).toMatchObject({invitee_email:null,ends_at:"2026-03-15T10:45:00.000Z"});
  await back(meetings.setMeetingStatus(id,"canceled",form()),"msg=status");
  expect(db.all("PATCH:meetings")[0].body.canceled_reason).toBeNull();
  db.rows["GET:meetings"]=[{id,status:"booked",starts_at:stamp}];
  db.errorCodes.set("PATCH:meetings","42501");
  await back(meetings.updateMeeting(id,meeting()),"error=save");
});

test("concurrent insert races update the winning booking and fail if it disappeared",async()=>{
  db.errorCodes.set("POST:meetings","23505");
  expect(await apply({})).toBe("error");
  let reads=0;
  Object.defineProperty(db.rows,"GET:meetings",{get:()=>++reads===1?[]:[{id,status:"booked"}]});
  expect(await apply({email:null,name:null,location:null,joinUrl:null})).toBe("ok");
  expect(db.all("PATCH:meetings")[0].query.get("id")).toBe("eq."+id);
});

test("handles both delivery orders of a moved booking",async()=>{
  let reads=0;
  Object.defineProperty(db.rows,"GET:meetings",{get:()=>++reads===2?[]:[{id,status:"booked"}]});
  expect(await apply({kind:"moved",otherId:"later"})).toBe("ok");
  expect(await apply({kind:"moved",otherId:"later"})).toBe("ok");
  const [moved,canceled]=db.all("PATCH:meetings");
  expect(moved.body).toEqual({external_event_id:"later",status:"rescheduled"});
  expect(canceled.body.status).toBe("canceled");
  db.failures.add("PATCH:meetings");
  expect(await apply({kind:"moved",otherId:"later"})).toBe("error");
});

test("rejects malformed or out-of-window webhook headers and unrecognized payloads",()=>{
  expect(verifyCal("fixture","body","nonhex")).toBe(false);
  for(const header of [null,"t=1,v1=00","t=b,v1=00","t=900","v1=00"])
    expect(verifyCalendly("fixture","body",header,900)).toBe(false);
  expect(parseCal({triggerEvent:"other",payload:{uid:"a"}})).toBeNull();
  expect(parseCal({triggerEvent:"BOOKING_CREATED"})).toBeNull();
  expect(parseCalendly({event:"other",payload:{uri:"a"}})).toBeNull();
});

test("normalizes Cal replacements, guest addresses, dates and locations",()=>{
  const calEvent=(values:Record<string,unknown>)=>parseCal({triggerEvent:"BOOKING_RESCHEDULED",payload:{uid:"new",...values}});
  expect(calEvent({rescheduleUid:"old",attendees:[{email:"A@example.org"}],startTime:stamp,location:"Office",
    title:"Intro",metadata:{videoCallUrl:"https://example.org/call"}})).toMatchObject({
    email:"a@example.org",kind:"rescheduled",otherId:"old",startsAt:stamp,location:"Office",joinUrl:"https://example.org/call"});
  expect(calEvent({fromReschedule:"earlier",location:"https://example.org/call",startTime:"1999",endTime:"2101"}))
    .toMatchObject({otherId:"earlier",startsAt:null,endsAt:null,location:null,joinUrl:"https://example.org/call"});
  expect(calEvent({startTime:"invalid",attendees:[{email:"bad"}]})).toMatchObject({startsAt:null,email:null});
});

test("matches the two Calendly reschedule events using their invitee identifiers",()=>{
  const parse=(event:string,data:Record<string,unknown>)=>parseCalendly({event,payload:{uri:"one",...data}});
  expect(parse("invitee.created",{})).toMatchObject({kind:"created",title:"Booked call"});
  expect(parse("invitee.created",{old_invitee:"old",scheduled_event:{name:"Demo"}})).toMatchObject({kind:"rescheduled",otherId:"old",title:"Demo"});
  expect(parse("invitee.canceled",{rescheduled:true,new_invitee:"next"})).toMatchObject({kind:"moved",otherId:"next"});
  expect(parse("invitee.canceled",{cancellation:{reason:"Away"}})).toMatchObject({kind:"canceled",reason:"Away"});
});

test("Cal bookings allow missing deals and updates without new dates",async()=>{
  db.rows["GET:contacts"]=[{id}];
  await applyBookingEvent(db.client,"org","cal",{...event,kind:"rescheduled",endsAt:"2026-03-15T10:15:00Z"});
  expect(db.all("POST:meetings")[0].body).toMatchObject({source:"calcom",status:"rescheduled",deal_id:null,ends_at:"2026-03-15T10:15:00Z"});
  db.rows["GET:meetings"]=[{id,status:"booked"}];
  await apply({startsAt:null});
  expect(db.all("PATCH:meetings")[0].body).not.toHaveProperty("starts_at");
});
