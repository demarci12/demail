import { afterEach, describe, expect, test, vi } from "vitest";
import { POST, DELETE } from "@/app/api/v1/contacts/[id]/labels/[labelId]/route";
import { generateKey } from "@/lib/api/keys";
import { openApiDocument } from "@/lib/api/openapi";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTACT = "22222222-2222-4222-8222-222222222222";
const LABEL = "33333333-3333-4333-8333-333333333333";
const KEY = generateKey();
const PATH = `/api/v1/contacts/${CONTACT}/labels/${LABEL}`;

function invoke(method: "POST" | "DELETE", params = { id: CONTACT, labelId: LABEL }) {
  const request = new Request(`https://demail.test${PATH}`, { method, headers: { authorization: `Bearer ${KEY.token}` } });
  return (method === "POST" ? POST : DELETE)(request, { params: Promise.resolve(params) });
}

function setup({ scope = "contacts:write", role = "member", missing = "", insertCode = "" } = {}) {
  const readContact = vi.fn().mockResolvedValue({ data: missing === "contacts" ? null : { id: CONTACT }, error: null });
  const readLabel = vi.fn().mockResolvedValue({ data: missing === "labels" ? null : { id: LABEL }, error: null });
  const contactId = vi.fn().mockReturnValue({ maybeSingle: readContact });
  const labelId = vi.fn().mockReturnValue({ maybeSingle: readLabel });
  const contactOrg = vi.fn().mockReturnValue({ eq: contactId });
  const labelOrg = vi.fn().mockReturnValue({ eq: labelId });
  const insert = vi.fn().mockResolvedValue({ error: insertCode ? { code: insertCode } : null });
  const deleteLabel = vi.fn().mockResolvedValue({ error: null });
  const deleteContact = vi.fn().mockReturnValue({ eq: deleteLabel });
  const deleteOrg = vi.fn().mockReturnValue({ eq: deleteContact });
  const client = {
    from: vi.fn((table: string) => {
      switch (table) {
        case "api_keys": return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: CONTACT, organization_id: ORG, secret_hash: KEY.hash, scopes: [scope], created_by: CONTACT } }) }) }) };
        case "organization_members": return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) }) };
        case "organizations": return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { agency_id: null } }) }) }) };
        case "contacts": return { select: () => ({ eq: contactOrg }) };
        case "labels": return { select: () => ({ eq: labelOrg }) };
        case "contact_labels": return { insert, delete: () => ({ eq: deleteOrg }) };
        default: throw new Error(`Unexpected query table: ${table}`);
      }
    }),
    rpc: async () => ({ data: 1, error: null }),
  };
  vi.mocked(createAdminClient).mockReturnValue(client as unknown as ReturnType<typeof createAdminClient>);
  return { contactId, contactOrg, labelId, labelOrg, insert, deleteOrg, deleteContact, deleteLabel };
}

afterEach(() => vi.clearAllMocks());

describe("REST contact labels", () => {
  test("assigns in the authorized workspace after checking both references", async () => {
    const calls = setup();
    const response = await invoke("POST");
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(calls.contactOrg).toHaveBeenCalledWith("organization_id", ORG);
    expect(calls.contactId).toHaveBeenCalledWith("id", CONTACT);
    expect(calls.labelOrg).toHaveBeenCalledWith("organization_id", ORG);
    expect(calls.labelId).toHaveBeenCalledWith("id", LABEL);
    expect(calls.insert).toHaveBeenCalledWith({ organization_id: ORG, contact_id: CONTACT, label_id: LABEL });
  });

  test("removes only the identified pair in the authorized workspace", async () => {
    const calls = setup();
    expect((await invoke("DELETE")).status).toBe(204);
    expect(calls.deleteOrg).toHaveBeenCalledWith("organization_id", ORG);
    expect(calls.deleteContact).toHaveBeenCalledWith("contact_id", CONTACT);
    expect(calls.deleteLabel).toHaveBeenCalledWith("label_id", LABEL);
    expect(calls.insert).not.toHaveBeenCalled();
  });

  test.each(["contacts", "labels"])("returns 404 without writing when %s are unavailable", async (missing) => {
    const calls = setup({ missing });
    for (const method of ["POST", "DELETE"] as const) {
      const response = await invoke(method);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
    }
    expect(calls.insert).not.toHaveBeenCalled();
    expect(calls.deleteOrg).not.toHaveBeenCalled();
  });

  test("rejects invalid IDs before looking up contacts or labels", async () => {
    const calls = setup();
    expect((await invoke("POST", { id: CONTACT, labelId: "not-a-uuid" })).status).toBe(404);
    expect(calls.contactOrg).not.toHaveBeenCalled();
    expect(calls.labelOrg).not.toHaveBeenCalled();
  });

  test("handles duplicate assignments and references deleted during the write", async () => {
    setup({ insertCode: "23505" });
    expect((await invoke("POST")).status).toBe(204);
    setup({ insertCode: "23503" });
    expect((await invoke("POST")).status).toBe(404);
  });

  test.each([{ scope: "contacts:read" }, { scope: "labels:write" }, { role: "viewer" }])("requires a live contact-write key (%o)", async (key) => {
    const calls = setup(key);
    expect((await invoke("POST")).status).toBe(403);
    expect((await invoke("DELETE")).status).toBe(403);
    expect(calls.contactOrg).not.toHaveBeenCalled();
    expect(calls.labelOrg).not.toHaveBeenCalled();
  });

  test("documents both methods and their path parameters", () => {
    const route = openApiDocument("https://demail.test").paths["/api/v1/contacts/{id}/labels/{labelId}"];
    expect(route.post["x-scope"]).toBe("contacts:write");
    expect(route.delete["x-scope"]).toBe("contacts:write");
    expect(route.delete.parameters.map((param) => param.name)).toEqual(["id", "labelId"]);
  });
});
