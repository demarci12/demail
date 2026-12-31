// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { act, createElement as h, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ImportWizard as Mailboxes } from "@/app/app/mailboxes/import/import-wizard";
import Contacts from "@/app/app/contacts/import/import-wizard";
import { GuidedWizard } from "@/app/app/campaigns/guided/wizard";
import { campaignTemplates } from "@/lib/campaign-templates";

const api = vi.hoisted(() => ({
  checkAddresses: vi.fn(), importBatch: vi.fn(), importCheckpoint: vi.fn(), verifyPendingContacts: vi.fn(),
  previewGuidedAudience: vi.fn(), createGuidedCampaign: vi.fn(), writeGuidedSequence: vi.fn(),
}));
vi.mock("@/app/app/mailboxes/import/actions", () => api);
vi.mock("@/app/app/contacts/import/checkpoint", () => api);
vi.mock("@/app/app/contacts/actions", () => api);
vi.mock("@/app/app/campaigns/actions", () => api);
let root: Root;
const box = () => h(Mailboxes, { orgId: "org", providers: { google: true, microsoft: true } });
const contacts = () => h(Contacts, { workspace: "org", actor: "actor" });
const wizard = () => h(GuidedWizard, {
  error: null, canManage: true, templates: campaignTemplates("en"), ai: "ready",
  mailboxes: [{ id: "box", name: "Team", email: "sender@example.org", active: true, paused: false }],
  contactCount: 2, labels: [{ id: "vip", name: "VIP" }], segments: [], customFields: ["region"], saved: [],
});
const mount = async (view: ReactElement) => act(async () => { root.render(view); });
const text = () => document.body.textContent ?? "";
const buttons = () => Array.from(document.querySelectorAll("button"));
function button(label: string) {
  const match = buttons().find(b => b.textContent.trim() === label);
  if (!match) throw Error("Missing " + label + " among " + buttons().map(b => b.textContent).join("|"));
  return match;
}
const click = async (target: string | HTMLElement) => act(async () => {
  (typeof target === "string" ? button(target) : target).click();
});
async function fill(selector: string, value: string) {
  const field = document.querySelector(selector);
  if (!field) throw Error("Missing " + selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
async function upload(csv: string, size?: number) {
  const file = document.querySelector('input[type="file"]')!;
  const bytes = new TextEncoder().encode(csv);
  Object.defineProperty(file, "files", { configurable: true, value: [{ name: "Pilot.csv", size: size ?? bytes.length, arrayBuffer: async () => bytes.buffer }] });
  await act(async () => { file.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function until(predicate: () => boolean) {
  for (let i=0; i<400 && !predicate(); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve,5)); });
  expect(predicate(), text().slice(-300)).toBe(true);
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("crypto",webcrypto);
  vi.stubGlobal("scrollTo",vi.fn());
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  api.checkAddresses.mockResolvedValue({ facts: { hosts: {}, existing: [] } });
  api.verifyPendingContacts.mockResolvedValue({ checked: 1, remaining: 0, invalid: 0 });
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const csv = "email,password,smtp_host,smtp_port,imap_host,imap_port\n";
const row = (n: number) => "one" + n + "@example.org,mock-password,smtp.example.org,465,imap.example.org,993";
test("mailbox mapping hides credentials and retries only the rejected account", async () => {
  await mount(box());
  await fill("textarea", csv + row(1) + "\n" + row(2));
  await click("Continue");
  expect(text()).not.toContain("mock-password");
  await click("Check the list");
  expect(api.checkAddresses).toHaveBeenCalledWith("org",["one1@example.org","one2@example.org"]);
  expect(text()).not.toContain("mock-password");
  api.importBatch.mockResolvedValueOnce({ outcomes: ["connected","auth"] }).mockResolvedValueOnce({ outcomes: ["connected"] });
  await click("Test and import 2");
  await fill('input[type="password"]',"replacement");
  await click("Retry failed (1)");
  expect(api.importBatch.mock.calls[1][1]).toMatchObject([{ email: "one2@example.org", smtp: { password: "replacement" }, imap: { password: "replacement" } }]);
  await click("Import another list");
  expect(document.querySelector("textarea")?.value).toBe("");
});

test("mailbox import handles file size, reassignment, workspace changes and interrupted batches", async () => {
  await mount(box());
  await upload("", 3_000_000);
  expect(text()).toContain("larger than 2 MB");
  await upload(csv + row(1));
  await fill("select","ignore");
  expect(button("Check the list").disabled).toBe(true);
  await fill("select","email");
  api.checkAddresses.mockResolvedValueOnce({ error: "workspace" });
  await click("Check the list");
  expect(text()).toContain("switched to another workspace");
  await click("Check the list");
  api.importBatch.mockRejectedValueOnce(Error("offline"));
  await click("Test and import 1");
  expect(text()).toContain("Something went wrong");
  expect(button("Retry failed (1)").disabled).toBe(false);
});

test("invalid contact headers and mismatched columns never open a checkpoint", async () => {
  await mount(contacts());
  await upload("email,email\na@example.org,b@example.org");
  await until(() => text().includes("unique, non-empty header"));
  await upload("email,name\na@example.org,Anne,extra");
  await until(() => text().includes("Check CSV quotes"));
  expect(api.importCheckpoint).not.toHaveBeenCalled();
});

const progress = { id: "job", label_id: "label", next_batch: 0, blocked: 0, created: 0, updated: 0, skipped: 0, tagged: 0 };
test("contact import checkpoints opt-outs before contacts, then starts verification", async () => {
  await mount(contacts());
  await upload("email,first_name,subscribed\none@example.org,Ana,true\ntwo@example.org,Ben,false");
  await until(() => buttons().some(b => b.textContent === "Review import"));
  await click("Review import");
  api.importCheckpoint.mockImplementation(async request => ({
    progress: { ...progress, next_batch: request.type === "open" ? 0 : request.index + 1 },
  }));
  await click("Import");
  await until(() => api.verifyPendingContacts.mock.calls.length > 0);
  const [open,first,second] = api.importCheckpoint.mock.calls.map(([r]) => r);
  expect(open).toMatchObject({ workspace: "org", actor: "actor", type: "open", blocks: 1, label: "Pilot" });
  expect(JSON.parse(first.body)).toMatchObject({ kind: "block", rows: ["two@example.org"] });
  expect(JSON.parse(second.body)).toMatchObject({ kind: "contacts", rows: [{ email: "one@example.org" }] });
  expect(api.verifyPendingContacts).toHaveBeenCalledWith("org");
});

test("guided setup requires a name, sender, audience, complete copy and a current review", async () => {
  await mount(wizard());
  await click("Continue");
  expect(text()).toContain("Give the campaign a name");
  await fill('input:not([type="hidden"])',"Spring");
  await click("Continue");
  const sender = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  await click(sender);
  await click("Continue");
  expect(text()).toContain("Pick at least one mailbox");
  await click(sender);
  await click("Continue");
  await click("Continue");
  expect(text()).toContain("Pick who should receive");
  await click(buttons().find(b => b.textContent.includes("All subscribed"))!);
  await click("Continue");
  for (const field of document.querySelectorAll("textarea")) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field, "Meet our team");
      field.dispatchEvent(new Event("input",{ bubbles: true }));
    });
  }
  api.previewGuidedAudience.mockRejectedValueOnce(Error()).mockResolvedValueOnce({ status: "ready", count: 2, fingerprint: "checked" });
  await click("Continue");
  expect(button("Create campaign").disabled).toBe(true);
  await click("Check again");
  api.createGuidedCampaign.mockResolvedValue("Review again");
  await click("Create campaign");
  const sent = api.createGuidedCampaign.mock.calls[0][0];
  expect(sent.get("audience_fingerprint")).toBe("checked");
  expect(sent.get("audience")).toBe("all");
  expect(sent.get("mailbox")).toBe("box");
  expect(text()).toContain("Review again");
});

test("stopping after the first mailbox batch leaves unattempted rows available for retry", async () => {
  await mount(box());
  await upload(csv + [1,2,3,4,5].map(row).join("\n"));
  await click("Check the list");
  const pending = Promise.withResolvers<{ outcomes: string[] }>();
  api.importBatch.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ outcomes: ["connected"] });
  await click("Test and import 5");
  expect(window.dispatchEvent(new Event("beforeunload",{ cancelable: true }))).toBe(false);
  await click("Stop");
  await act(async () => pending.resolve({ outcomes: Array(4).fill("connected") }));
  expect(api.importBatch).toHaveBeenCalledOnce();
  await click("Retry failed (1)");
  expect(api.importBatch.mock.calls[1][1]).toMatchObject([{ email: "one5@example.org" }]);
  expect(window.dispatchEvent(new Event("beforeunload",{ cancelable: true }))).toBe(true);
});

async function contactReview() {
  await mount(contacts());
  await upload("email,name\na@example.org,Anne");
  await until(() => buttons().some(b => b.textContent === "Review import"));
  await click("Review import");
}
test("a lost response resumes the saved import without replaying committed rows", async () => {
  await contactReview();
  api.importCheckpoint.mockResolvedValueOnce({ progress }).mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({ progress: { ...progress, next_batch: 1, created: 1 } });
  await click("Import");
  await until(() => text().includes("connection was interrupted"));
  await click("Resume import");
  await until(() => text().includes("already finished"));
  expect(api.importCheckpoint.mock.calls.map(([r]) => r.type)).toEqual(["open","apply","open"]);
  expect(api.verifyPendingContacts).not.toHaveBeenCalled();
});
test("stale labels need an explicit restart and stalled verification reports pending addresses", async () => {
  await contactReview();
  api.importCheckpoint.mockResolvedValueOnce({ progress: { ...progress, stale: true } })
    .mockResolvedValueOnce({ progress }).mockResolvedValueOnce({ progress: { ...progress, next_batch: 1, created: 1 } });
  api.verifyPendingContacts.mockResolvedValue({ remaining: 1, checked: 0, invalid: 0 });
  await click("Import");
  await until(() => text().includes("label was renamed"));
  await click("Import again");
  await until(() => text().includes("Verification could not finish"));
  expect(api.importCheckpoint.mock.calls[1][0].restart).toBe("job");
});

test("guided AI drafting stays editable and incomplete follow-ups block review", async () => {
  await mount(wizard());
  await click(buttons().find(b => b.textContent.includes("Start from scratch"))!);
  await click("Continue");
  await click("Continue");
  await click(buttons().find(b => b.textContent.includes("VIP"))!);
  await click("Continue");
  await click("Write my emails");
  expect(text()).toContain("Answer all three");
  await fill('input[placeholder*="websites"]',"Pilot");
  await fill('input[placeholder*="owners"]',"Shops");
  await fill('input[placeholder*="appointments"]',"Bookings");
  api.writeGuidedSequence.mockResolvedValueOnce({ ok: false, error: "Try later" })
    .mockResolvedValueOnce({ ok: true, emails: [{ subject: "Hello", body: "Ready?" }] });
  await click("Write my emails");
  expect(text()).toContain("Try later");
  await click("Write my emails");
  expect(document.querySelector("textarea")?.value).toBe("Ready?");
  await click("Add a follow-up");
  await fill('input[type="number"]',"88");
  expect(document.querySelector<HTMLInputElement>('input[type="number"]')?.value).toBe("60");
  await click("Continue");
  expect(text()).toContain("Email 2 needs");
  await click(document.querySelector<HTMLButtonElement>('button[title="Remove this email"]')!);
  await fill("textarea","TODO");
  await click("Continue");
  expect(text()).toContain("waiting to be filled");
  expect(api.previewGuidedAudience).not.toHaveBeenCalled();
});
