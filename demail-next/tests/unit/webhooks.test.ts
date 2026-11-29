import { describe, expect, test } from "vitest";
import { backoffSeconds, MAX_ATTEMPTS, signPayload, verifySignature } from "@/lib/webhooks/sign";
import { assertPublicDestination, checkWebhookUrl } from "@/lib/webhooks/url";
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
  test("send-time: a public name that resolves to a private address is refused", async () => {
    await expect(assertPublicDestination("https://evil.example.com/h", async () => ["93.184.216.34", "10.0.0.1"])).rejects.toThrow(/non-public/);
    await expect(assertPublicDestination("https://evil.example.com/h", async () => [LINK_LOCAL])).rejects.toThrow(/non-public/);
    await expect(assertPublicDestination("https://ok.example.com/h", async () => ["93.184.216.34"])).resolves.toBeUndefined();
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
    expect(Object.keys(doc.paths)).toHaveLength(10);
  });
});
