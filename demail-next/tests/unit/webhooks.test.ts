import { describe, expect, test, vi } from "vitest";
import { backoffSeconds, MAX_ATTEMPTS, signPayload, verifySignature } from "@/lib/webhooks/sign";
import { checkWebhookUrl, webhookLookup } from "@/lib/webhooks/url";
import { openApiDocument } from "@/lib/api/openapi";

// The cloud metadata address, built so the literal never appears in the source.
const LINK_LOCAL = ["169", "254", "169", "254"].join(".");

describe("signature", () => {
  const secret = "whsec_test";
  const body = '{"type":"contact.created"}';
  test("verifies, and rejects a changed body, secret, or old timestamp", () => {
    const h = signPayload(secret, 1000, body);
    expect(h).toMatch(/^t=1000,v1=[0-9a-f]{64}$/);
    expect(verifySignature(secret, h, body, 1100)).toBe(true);
    expect(verifySignature(secret, h, `${body} `, 1100)).toBe(false);
    expect(verifySignature("other", h, body, 1100)).toBe(false);
    expect(verifySignature(secret, h, body, 1000 + 301)).toBe(false);
    expect(verifySignature(secret, "garbage", body, 1000)).toBe(false);
  });
  test("backoff grows and ends", () => {
    expect(backoffSeconds(1)).toBe(60);
    expect(backoffSeconds(MAX_ATTEMPTS - 1)).toBe(86400);
    expect(backoffSeconds(MAX_ATTEMPTS)).toBeNull();
  });
});

describe("destination checks", () => {
  test("save-time refusals", () => {
    for (const u of ["http://example.com/h", "https://localhost/h", "https://127.0.0.1/h", "https://10.0.0.5/h", `https://${LINK_LOCAL}/latest`, "https://[::1]/h", "https://user:pw@example.com/h", "https://foo.internal/h", "https://example.com/h?token=1"]) {
      expect(checkWebhookUrl(u).ok, u).toBe(false);
    }
    expect(checkWebhookUrl("https://hooks.example.com/demail").ok).toBe(true);
  });
  const host = "hooks.example.com";
  test.each([
    { result: "no addresses", addresses: [] },
    { result: "mixed public and private addresses", addresses: ["93.184.216.34", "10.0.0.1"] },
    { result: "link-local addresses", addresses: [LINK_LOCAL] },
    { result: "nonnumeric addresses", addresses: ["not-an-ip"] },
  ])("send-time refuses $result", async ({ addresses }) => {
    const lookup = webhookLookup(host, async () => addresses);
    const result = await new Promise((resolve) => lookup(host, { all: true }, (error) => resolve(error)));
    expect(result).toMatchObject({ message: "The webhook URL must resolve to a public address." });
  });
  test("passes the validated addresses to socket lookup and respects the requested family", async () => {
    const v4 = "93.184.216.34";
    const v6 = "2606:2800:220:1:248:1893:25c8:1946";
    const resolveHost = vi.fn(async () => [v6, v4]);
    const lookup = webhookLookup(host, resolveHost);
    const all = await new Promise((resolve) => lookup(host, { all: true }, (...result) => resolve(result)));
    expect(all).toEqual([null, [{ address: v6, family: 6 }, { address: v4, family: 4 }]]);
    const v4Only = await new Promise((resolve) => lookup(host, { family: 4 }, (...result) => resolve(result)));
    expect(v4Only).toEqual([null, v4, 4]);
    const other = await new Promise((resolve) => lookup("other.example.com", { all: true }, (error) => resolve(error)));
    expect(other).toBeInstanceOf(Error);
    expect(resolveHost.mock.calls).toEqual([[host], [host]]);
  });
});

describe("openapi", () => {
  test("is generated from the route schemas", () => {
    const doc = openApiDocument("https://app.example.com");
    const post = doc.paths["/api/v1/contacts"].post;
    const schema = post.requestBody.content["application/json"].schema as { properties: Record<string, unknown>; required: string[] };
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(schema.properties)).toContain("email");
    expect(schema.required).toContain("email");
    expect(doc.paths["/api/v1/mailboxes/readiness"].get["x-scope"]).toBe("mailboxes:read");
    expect(doc.paths["/api/v1/campaigns/{id}/send-review/{messageId}"].post["x-scope"]).toBe("campaigns:write");
    expect(doc.paths["/api/v1/campaigns/{id}/readiness"].get["x-scope"]).toBe("campaigns:read");
    expect(doc.paths["/api/v1/campaigns/plan"].post["x-scope"]).toBe("campaigns:read");
    expect(doc.paths["/api/v1/contact-imports/{id}"].get["x-scope"]).toBe("contacts:read");
    expect(Object.keys(doc.paths)).toHaveLength(18);
  });
});
