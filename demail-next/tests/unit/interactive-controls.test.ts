// @vitest-environment jsdom
import { act, createElement as h, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PagedForm } from "@/app/f/[slug]/paged-form";
import { ExportButton } from "@/app/app/contacts/export-button";
import { FilteredLabelForm } from "@/app/app/contacts/filtered-label-form";
import { FindEmails } from "@/app/app/leads/find-emails";
import { MfaPanel } from "@/components/mfa-panel";
import { translator } from "@/lib/i18n";
import { downloadTypes, type DownloadFormat } from "@/lib/segments/read-download";

const t=translator("en");
const api=vi.hoisted(()=>({refresh:vi.fn(),reviewLabel:vi.fn(),findEmails:vi.fn(),listFactors:vi.fn(),enroll:vi.fn(),unenroll:vi.fn(),challengeAndVerify:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>api}));
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({auth:{mfa:api}})}));
vi.mock("@/app/app/contacts/filtered-label-action",()=>api);
vi.mock("@/app/app/leads/actions",()=>api);
let root:Root;
const render=(child:ReactElement)=>act(async()=>root.render(child));
const click=(index=0)=>act(async()=>document.querySelectorAll("button")[index].click());
const status=()=>document.querySelector('[role="status"]')?.textContent;
const request=vi.fn();
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("fetch",request);
  const el=document.createElement("main");
  document.body.append(el);
  root=createRoot(el);
});
afterEach(async()=>{
  await act(async()=>root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("multi-step forms validate each step and return to stale answers before final submission",async()=>{
  await render(h(PagedForm,{action:"/api/forms/test",accent:"#112233",focus:true,mutedClass:"",
    submitLabel:"Finish",hiddenInputs:null,captcha:null,finalPage:h("input",{name:"consent",type:"checkbox",required:true}),
    pages:[h("input",{name:"email",type:"email",required:true}),h("textarea",{name:"note"})]}));
  const form=document.querySelector("form")!;
  const email=document.querySelector("input")!;
  const submit=async()=>{
    const event=new Event("submit",{bubbles:true,cancelable:true});
    await act(async()=>{form.dispatchEvent(event);});
    return event.defaultPrevented;
  };
  const page=()=>document.querySelector("[data-page]:not([hidden])")?.getAttribute("data-page");
  expect(await submit()).toBe(true);
  expect(page()).toBe("0");
  email.value="ana@example.org";
  await submit();
  expect(page()).toBe("1");
  expect(document.activeElement?.tagName).toBe("TEXTAREA");
  expect(await submit()).toBe(true);
  await click();
  expect(document.activeElement).toBe(email);
  await submit();
  email.value="";
  expect(await submit()).toBe(true);
  expect(page()).toBe("0");
  email.value="ana@example.org";
  await submit();
  document.querySelector<HTMLInputElement>('[name="consent"]')!.checked=true;
  expect(await submit()).toBe(false);
  expect(new FormData(form).get("email")).toBe("ana@example.org");
});

const selection=(child:ReactElement)=>h("form",null,h("input",{type:"checkbox",name:"id",value:"one",defaultChecked:true}),
  h("input",{type:"checkbox",name:"id",value:"two"}),child);
const download=(selected=true)=>h(ExportButton,{workspace:"org",href:"/export?q=ada",selected});
test("exports only selected contacts in each format, marks partial results and revokes temporary URLs",async()=>{
  vi.useFakeTimers();
  const revoke=vi.fn();
  const LocalURL=class extends URL {static createObjectURL=()=> "blob:https://example.org/export";static revokeObjectURL=revoke;};
  vi.stubGlobal("URL",LocalURL);
  const save=vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  await render(selection(download()));
  for(const [index,format] of (["csv","xlsx","json"] as DownloadFormat[]).entries()){
    const partial=index===1;
    const filename="contacts"+(partial?"-partial":"")+"."+format;
    request.mockResolvedValueOnce(new Response("fixture",{headers:{"content-type":downloadTypes[format],
      "content-disposition":'attachment; filename="'+filename+'"',"x-export-rows":"1","x-export-partial":String(partial)}}));
    await click(index);
    const [url,init]=request.mock.calls[index];
    expect(url.searchParams.get("format")).toBe(format);
    expect(init.headers.get("x-export-workspace")).toBe("org");
    expect(init.headers.get("x-export-selection")).toBe("one");
    expect(init.redirect).toBe("error");
    expect(status()).toBe(t(partial?"contacts.exportPartial":"contacts.exportDone",{count:1}));
    expect((save.mock.instances[index] as unknown as HTMLAnchorElement).download).toBe(filename);
  }
  await vi.advanceTimersByTimeAsync(30000);
  expect(revoke).toHaveBeenCalledTimes(3);
});

test("changing selection or canceling aborts a pending export without displaying an error",async()=>{
  request.mockImplementation((_:unknown,{signal}:{signal:AbortSignal})=>new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error()))));
  await render(selection(download()));
  await click();
  await act(async()=>document.querySelector("input")!.click());
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  await click();
  await click();
  expect(request.mock.calls[1][1].signal.aborted).toBe(true);
  expect(status()).toBe("");
  await render(download());
  await click();
  expect(status()).toBe(t("contacts.exportFailed"));
  await render(download(false));
  request.mockResolvedValueOnce(new Response("login"));
  await click();
  expect(status()).toBe(t("contacts.exportFailed"));
  expect(request.mock.calls.at(-1)![1].headers.has("x-export-selection")).toBe(false);
});

test("label changes require a matching preview and lock the operation until canceled",async()=>{
  const view=(total:number)=>h(FilteredLabelForm,{workspace:"org",search:"q=Ada",labels:[{id:"vip",name:"VIP"}],total});
  await render(view(1001));
  expect(document.querySelector("form")).toBeNull();
  await render(view(5));
  const [op,label]=document.querySelectorAll("select");
  for(const el of [op,label]) await act(async()=>{el.selectedIndex=1;el.dispatchEvent(new Event("change",{bubbles:true}));});
  const result={preview_id:"review",selected:5,would_change:2};
  api.reviewLabel.mockResolvedValueOnce({result:{...result,would_change:0}}).mockResolvedValueOnce({result})
    .mockResolvedValueOnce({result:{changed:2}}).mockResolvedValueOnce({error:"contacts.unavailable"}).mockRejectedValueOnce(Error());
  await click();
  expect(document.querySelector("button")?.disabled).toBe(true);
  await click(1);
  expect(label.disabled).toBe(false);
  await click();
  expect(op.disabled).toBe(true);
  await click();
  expect(api.reviewLabel).toHaveBeenLastCalledWith("org",{filters:{q:"Ada"},label_id:"vip",operation:"remove"},"review");
  expect(status()).toBe(t("contacts.labelDone",{n:2}));
  for(let i=0;i<2;i++){
    await click();
    expect(status()).toBe(t("contacts.unavailable"));
  }
});

test("email lookup respects selected leads and stops after the in-flight batch",async()=>{
  await render(h(FindEmails,{searchId:"none",unread:0}));
  expect(document.querySelector("button")).toBeNull();
  const view=h(FindEmails,{searchId:"search",unread:2});
  const batch=Promise.withResolvers<{read:number;emails:number;left:number}>();
  api.findEmails.mockReturnValueOnce(batch.promise);
  await render(selection(view));
  await click();
  await click();
  await act(async()=>batch.resolve({read:1,emails:1,left:1}));
  expect(api.findEmails).toHaveBeenCalledExactlyOnceWith("search",["one"]);
  expect(status()).toBe(t("lf.run.stopped",{read:1,emails:1,left:1}));
  await render(view);
  api.findEmails.mockResolvedValueOnce({read:1,emails:0,left:1}).mockResolvedValueOnce({read:1,emails:1,left:0})
    .mockResolvedValueOnce({read:0,emails:0,left:2,stop:"cap"}).mockRejectedValueOnce(Error());
  await click();
  expect(status()).toBe(t("lf.run.done",{read:2,emails:1,left:0}));
  await click();
  expect(status()).toBe(t("lf.run.cap",{read:0,emails:0,left:2}));
  await click();
  expect(status()).toBe(t("lf.run.failed",{read:0,emails:0,left:2}));
  await render(h(FindEmails,{searchId:"search",unread:0}));
  expect(document.querySelector("button")).toBeNull();
});

const factor={id:"factor",factor_type:"totp",status:"verified"};
async function code(){
  const input=document.querySelector("input")!;
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"123456");
    input.dispatchEvent(new Event("input",{bubbles:true}));
  });
  await click();
}
test("enrollment removes only unfinished TOTP factors and clears setup data on verification",async()=>{
  api.listFactors.mockResolvedValueOnce({data:{all:[{...factor,status:"unverified"},{...factor,factor_type:"phone"}]}}).mockResolvedValue({data:{all:[factor]}});
  api.unenroll.mockResolvedValue({});
  api.enroll.mockResolvedValueOnce({error:true}).mockResolvedValueOnce({data:{id:"new",totp:{secret:"example",qr_code:"data:image/png;base64,AA=="}}});
  await render(h(MfaPanel,{mode:"enroll"}));
  await click();
  expect(document.body.textContent).toContain(t("sec.failed"));
  expect(api.unenroll).toHaveBeenCalledExactlyOnceWith({factorId:"factor"});
  await click();
  expect(document.body.textContent).toContain("example");
  api.challengeAndVerify.mockResolvedValue({});
  await code();
  expect(api.challengeAndVerify).toHaveBeenCalledWith({factorId:"new",code:"123456"});
  expect(document.body.textContent).not.toContain("example");
  expect(api.refresh).toHaveBeenCalledOnce();
});
test("challenge and removal failures leave the verified factor displayed",async()=>{
  api.listFactors.mockResolvedValue({data:{all:[factor]}});
  api.challengeAndVerify.mockResolvedValue({error:true});
  await render(h(MfaPanel,{mode:"challenge"}));
  await code();
  expect(document.body.textContent).toContain(t("sec.failed"));
  await render(h(MfaPanel,{mode:"manage"}));
  api.unenroll.mockResolvedValueOnce({error:true}).mockResolvedValueOnce({});
  await click();
  expect(document.body.textContent).toContain("Authenticator");
  expect(api.refresh).not.toHaveBeenCalled();
  api.listFactors.mockResolvedValue({data:null});
  await click();
  expect(api.refresh).toHaveBeenCalledOnce();
  expect(document.querySelector("li")).toBeNull();
});
