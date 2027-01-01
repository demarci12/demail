// @vitest-environment jsdom
import { act,createElement as h } from "react";
import { createRoot,type Root } from "react-dom/client";
import { afterEach,beforeEach,expect,test,vi } from "vitest";
import { ImportCard } from "@/app/app/settings/data/import-card";
import { IMPORT_TABLES,ArchiveFailure,type Archive,type TableData } from "@/lib/import/archive";
import { translator } from "@/lib/i18n";
import { id } from "./workflow-db";

const api=vi.hoisted(()=>({refresh:vi.fn(),readArchive:vi.fn(),importBatch:vi.fn(),startImport:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>api}));
vi.mock("next/link",()=>({default:"a"}));
vi.mock("@/lib/import/archive",async original=>({...await original<typeof import("@/lib/import/archive")>(),readArchive:api.readArchive}));
vi.mock("@/app/app/settings/data/actions",()=>api);
const t=translator("en");
let root:Root;
let archive:Archive;
const counts={added:1,existing:0,skipped:0};
const open=()=>act(async()=>{
  const input=document.querySelector("input")!;
  Object.defineProperty(input,"files",{configurable:true,value:[new File([""],"export.zip")]});
  input.dispatchEvent(new Event("change",{bubbles:true}));
});
const click=(index=0)=>act(async()=>document.querySelectorAll("button")[index].click());
beforeEach(async()=>{
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const el=document.createElement("main");
  document.body.append(el);
  root=createRoot(el);
  archive={workspace:"Source",exportedAt:"2026-03-01",tables:Object.fromEntries(Object.keys(IMPORT_TABLES).map((key):[string,TableData]=>[key,{complete:true,rows:[]}])) as Archive["tables"]};
  archive.tables.contacts.rows=[{id,email:"ada@example.org",custom_fields:"{}",subscribed:"false"}];
  archive.tables.suppressed_domains.rows=[{id,domain:"example.org"}];
  api.readArchive.mockResolvedValue(archive);
  api.importBatch.mockResolvedValue({counts});
  api.startImport.mockResolvedValue({});
  await act(async()=>root.render(h(ImportCard,{workspace:{id,name:"Destination"}})));
});
afterEach(async()=>{
  await act(async()=>root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("preview locks suppressions to contact selection and applies opt-outs before contacts",async()=>{
  await open();
  expect(document.body.textContent).toContain("Source");
  expect(api.importBatch.mock.calls.every(([batch])=>batch.check)).toBe(true);
  const [blocks,contacts]=document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  expect(contacts.checked).toBe(true);
  expect(blocks.disabled).toBe(true);
  await act(async()=>contacts.click());
  expect(blocks.disabled).toBe(false);
  await act(async()=>contacts.click());
  await click();
  expect(api.startImport).toHaveBeenCalledWith(id,["blocks","contacts"]);
  const writes=api.importBatch.mock.calls.map(([batch])=>batch).filter(batch=>!batch.check);
  expect(writes.map(batch=>batch.kind)).toEqual(["domains","unsubscribed","contacts"]);
  expect(writes.at(-1).rows[0].subscribed).toBe(false);
  expect(api.refresh).toHaveBeenCalledOnce();
  expect(document.querySelector('a[href="/app/mailboxes"]')).toBeTruthy();
  await click();
  expect(document.querySelector('input[type="file"]')).toBeTruthy();
});

test("incomplete suppressions prevent contact import",async()=>{
  archive.tables.suppressed_recipients.complete=false;
  archive.exportedAt="bad";
  await open();
  expect(document.body.textContent).toContain(t("im.contactsRefused"));
  expect(document.querySelectorAll("input")[1].disabled).toBe(true);
  expect(api.importBatch.mock.calls.some(([b])=>b.kind==="contacts")).toBe(false);
});

test("archive, connection and start failures remain recoverable without premature writes",async()=>{
  api.readArchive.mockRejectedValueOnce(new ArchiveFailure("version")).mockRejectedValueOnce(Error());
  api.importBatch.mockRejectedValueOnce(Error());
  for(const key of ["im.err.version","im.err.damaged","im.errConnection"] as const){
    await open();
    expect(document.body.textContent).toContain(t(key));
  }
  await open();
  api.startImport.mockResolvedValueOnce({error:"Workspace changed"}).mockRejectedValueOnce(Error());
  await click();
  expect(document.body.textContent).toContain("Workspace changed");
  await click();
  expect(document.body.textContent).toContain(t("im.errConnection"));
  expect(api.importBatch.mock.calls.every(([batch])=>batch.check)).toBe(true);
  api.importBatch.mockResolvedValueOnce({error:"Stopped"});
  await click();
  expect(document.body.textContent).toContain(t("im.stopped"));
  expect(document.querySelector("a")).toBeNull();
});

test("shows progress while waiting for the archive and server authorization",async()=>{
  const reading=Promise.withResolvers<Archive>();
  api.readArchive.mockReturnValueOnce(reading.promise);
  await open();
  expect(document.querySelector('[role="progressbar"]')).toBeTruthy();
  await act(async()=>reading.resolve(archive));
  const starting=Promise.withResolvers<object>();
  api.startImport.mockReturnValueOnce(starting.promise);
  await click();
  expect(document.body.textContent).toContain(t("im.running"));
  api.importBatch.mockResolvedValue({counts:{...counts,skipped:1}});
  await act(async()=>starting.resolve({}));
  expect(document.body.textContent).toContain(t("im.skippedHelp"));
});
