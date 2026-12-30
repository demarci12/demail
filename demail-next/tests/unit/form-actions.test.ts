import { beforeEach, expect, test, vi } from "vitest";
import * as forms from "@/app/app/forms/actions";
import { form, id, other, workflowDb } from "./workflow-db";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("@/lib/org", () => ({ getOrgContext: async () => db.ctx }));
let db: ReturnType<typeof workflowDb>;
const email = { key: "email", label: "Email", maps_to: "email", type: "email", required: true };
const name = { key: "name", label: "Name", maps_to: "first_name", type: "text", required: false };
const input = { name: "Pilot", title: "Join", submit_label: "Apply", success_message: "Thanks",
  accent_color: "#0284C7", layout: "plain", daily_limit: "10", theme: "soft" };
const patches = () => db.all("PATCH:forms").map(c => c.body);
beforeEach(() => {
  db = workflowDb();
  db.rows["GET:forms"] = [{ id, fields: [email,name] }];
  db.rows["POST:forms"] = [{ id }];
});

test("creates a form, scopes labels and campaigns and normalizes its appearance", async () => {
  await expect(forms.createForm(form(input))).rejects.toThrow(id);
  expect(db.all("POST:forms")[0].body).toEqual({ name: "Pilot", organization_id: "org" });
  const settings = form({ ...input, label_id: other, campaign_id: other, focus_mode: "on" });
  await expect(forms.saveForm(id, settings)).rejects.toThrow("error=");
  db.rows["GET:labels"] = [{ id: other }];
  await expect(forms.saveForm(id, settings)).rejects.toThrow("error=");
  db.rows["GET:campaigns"] = [{ id: other }];
  await expect(forms.saveForm(id, settings)).rejects.toThrow("Form saved");
  expect(patches()).toMatchObject([{ accent_color: "#0284c7", focus_mode: true, campaign_id: other, label_id: other, daily_limit: 10 }]);
  for (const c of db.calls.slice(1)) expect(c.query.get("organization_id")).toBe("eq.org");
});

test.each([{ name: "" }, { submit_label: "" }, { success_message: "" }, { layout: "invalid" },
  { theme: "wrong" }, { accent_color: "blue" }, { daily_limit: "0" }, { redirect_url: "http://localhost" }])(
  "rejects invalid public form settings %j", async fields => {
    await expect(forms.saveForm(id, form({ ...input, ...fields }))).rejects.toThrow("error=");
    expect(patches()).toHaveLength(0);
  });

test("validates field keys, keeps mappings stable on reorder and protects email", async () => {
  const choice = { key: "plan", type: "select", maps_to: "custom", label: "Plan", options: " A\n\n B", page_break: "on" };
  await expect(forms.addField(id, form(choice))).rejects.toThrow("Fields saved");
  expect(patches()[0].fields).toMatchObject([email, name, { key: "plan", page_break: true, options: ["A","B"] }]);
  await expect(forms.updateField(id, 1, form(choice))).rejects.toThrow("Fields saved");
  expect(patches()[1].fields).toMatchObject([email, { key: "name" }]);
  await expect(forms.moveField(id, 1, "up")).rejects.toThrow("Fields saved");
  expect(patches()[2].fields).toMatchObject([name, email]);
  await expect(forms.removeField(id, 1)).rejects.toThrow("Fields saved");
  expect(patches()[3].fields).toMatchObject([email]);
  await expect(forms.removeField(id, 0)).rejects.toThrow("cannot be removed");
  await expect(forms.removeField(id, 2)).rejects.toThrow("no longer exists");
  await expect(forms.addField(id, form({ ...choice, key: "email" }))).rejects.toThrow("error=");
  expect(patches()).toHaveLength(4);
});

test("requires a manager, active mailbox and workspace recipients before saving mail", async () => {
  const mail = form({ notify_enabled: "on", double_opt_in: "on", recipient: id, mail_mailbox_id: other });
  mail.append("recipient", other);
  db.ctx.canManage = false;
  await expect(forms.saveFormMail(id, mail)).rejects.toThrow("Only owners");
  await expect(forms.deleteForm(id)).rejects.toThrow("Only owners");
  db.ctx.canManage = true;
  await expect(forms.saveFormMail(id, mail)).rejects.toThrow("active mailbox");
  db.rows["GET:mailboxes"] = [{ id: other }];
  await expect(forms.saveFormMail(id, mail)).rejects.toThrow("at least one member");
  expect(patches()).toHaveLength(0);
  db.rows["GET:organization_members"] = [{ user_id: id }];
  await expect(forms.saveFormMail(id, mail)).rejects.toThrow("Mail settings saved");
  expect(db.all("GET:mailboxes")[0].query.get("status")).toBe("eq.active");
  expect(db.all("POST:form_notify_recipients")[0].body).toEqual([{ user_id: id, form_id: id, organization_id: "org" }]);
  await expect(forms.saveFormMail(id, form())).rejects.toThrow("Mail settings saved");
  expect(patches()[1]).toEqual({ notify_enabled: false, double_opt_in: false, mail_mailbox_id: null });
  await expect(forms.deleteForm(id)).rejects.toThrow("Contacts stay");
  expect(db.all("DELETE:forms")[0].query.get("organization_id")).toBe("eq.org");
});
