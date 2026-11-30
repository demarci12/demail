import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { oneClickUnsubscribeUrl, signUnsubscribe, unsubscribeUrl, unsubscribeUrls, verifyUnsubscribe } from "@/lib/unsubscribe";
import { clickUrl, isOwnReader, openUrl, signClick, signOpen, verifyClick, verifyOpen } from "@/lib/tracking/token";
import { readerMarker } from "@/lib/tracking/reader";

const SECRET = "s".repeat(40);
const ORG = "11111111-1111-4111-8111-111111111111";
const CONTACT = "22222222-2222-4222-8222-222222222222";
const MSG = "33333333-3333-4333-8333-333333333333";
const saved = { ...process.env };

beforeEach(() => {
  delete process.env.UNSUBSCRIBE_SIGNING_SECRET;
  delete process.env.UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS;
  delete process.env.UNSUBSCRIBE_SIGNING_READ_UNTIL;
  delete process.env.UNSUBSCRIBE_TOKEN_FORMAT;
  Object.assign(process.env, {
    UNSUBSCRIBE_SECRET: SECRET,
    SUPABASE_SERVICE_ROLE_KEY: "x",
    RESEND_API_KEY: "x",
    CRON_SECRET: "c".repeat(16),
    NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "x",
    NEXT_PUBLIC_APP_URL: "https://app.example.com/",
  });
});
afterEach(() => {
  vi.useRealTimers();
  process.env = { ...saved };
});

// Ported from unsublink/signer_test.go.
describe("unsubscribe token", () => {
  test("TestRoundTrip returns both ids", () => {
    expect(verifyUnsubscribe(signUnsubscribe(ORG, CONTACT))).toEqual({ orgId: ORG, contactId: CONTACT });
  });
  test("TestTamperAndWrongKey: changing any character is invalid", () => {
    const token = signUnsubscribe(ORG, CONTACT);
    for (let i = 0; i < token.length; i += 3) {
      const bad = token.slice(0, i) + (token[i] === "a" ? "b" : "a") + token.slice(i + 1);
      expect(verifyUnsubscribe(bad), `char ${i}`).toBeNull();
    }
  });
  test("TestTamperAndWrongKey: another secret is invalid", () => {
    const token = signUnsubscribe(ORG, CONTACT);
    process.env.UNSUBSCRIBE_SECRET = "t".repeat(40);
    expect(verifyUnsubscribe(token)).toBeNull();
  });
  test("swapping the contact id under the same signature is invalid", () => {
    const sig = signUnsubscribe(ORG, CONTACT).split(".")[2];
    expect(verifyUnsubscribe(`${ORG}.${MSG}.${sig}`)).toBeNull();
  });
  test("wrong shape or non-uuid ids are invalid", () => {
    for (const t of ["", "a.b", "a.b.c.d", `${ORG}.${CONTACT}.`, `nope.${CONTACT}.x`]) expect(verifyUnsubscribe(t)).toBeNull();
  });
  test("TestURLOnCustomOrigin: only the origin differs, a trailing slash is dropped", () => {
    const token = signUnsubscribe(ORG, CONTACT);
    expect(unsubscribeUrl("https://a.example.com/", ORG, CONTACT)).toBe(`https://a.example.com/unsubscribe/${token}`);
    expect(unsubscribeUrl("https://link.acme.test", ORG, CONTACT)).toBe(`https://link.acme.test/unsubscribe/${token}`);
  });
  test("one-click URL uses the API path with the same token", () => {
    expect(oneClickUnsubscribeUrl("https://a.example.com", ORG, CONTACT)).toBe(`https://a.example.com/api/unsubscribe/${signUnsubscribe(ORG, CONTACT)}`);
  });

  test.each([
    "", "/relative", "//example.test", "https:/example.test", "https:///example.test",
    "ftp://example.test", "https://user:pass@example.test", "https://example.test?campaign=1",
    "https://example.test/#section", "https://exa\nmple.test", "https://",
  ])("returns no browser or one-click link for unusable base %j without signing", (base) => {
    process.env.UNSUBSCRIBE_SECRET = "short";
    expect(unsubscribeUrl(base, ORG, CONTACT)).toBe("");
    expect(oneClickUnsubscribeUrl(base, ORG, CONTACT)).toBe("");
  });

  test("keeps a valid HTTP base with a port and path prefix", () => {
    const token = signUnsubscribe(ORG, CONTACT);
    expect(unsubscribeUrl("http://localhost:3000/demail/", ORG, CONTACT)).toBe(`http://localhost:3000/demail/unsubscribe/${token}`);
    expect(oneClickUnsubscribeUrl("http://localhost:3000/demail/", ORG, CONTACT)).toBe(`http://localhost:3000/demail/api/unsubscribe/${token}`);
  });
  test("a secret under 32 characters is refused", () => {
    process.env.UNSUBSCRIBE_SECRET = "short";
    expect(() => signUnsubscribe(ORG, CONTACT)).toThrow();
  });

  test("a configured dedicated signer must meet the current key length requirement", () => {
    process.env.UNSUBSCRIBE_SIGNING_SECRET = "short";
    expect(() => signUnsubscribe(ORG, CONTACT)).toThrow();
  });

  test("browser and one-click links in both deployment versions verify during rotation", () => {
    const cutoff = "2027-01-01T00:00:00Z";
    const next = "t".repeat(40);
    const parsed = { orgId: ORG, contactId: CONTACT };
    const old = signUnsubscribe(ORG, CONTACT);
    const pixel = signOpen(MSG);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T23:59:59.999Z"));

    process.env.UNSUBSCRIBE_SIGNING_SECRET = next;
    process.env.UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS = SECRET;
    process.env.UNSUBSCRIBE_SIGNING_READ_UNTIL = cutoff;
    const browser = unsubscribeUrl("https://a.example.com", ORG, CONTACT);
    const oneClick = oneClickUnsubscribeUrl("https://a.example.com", ORG, CONTACT);
    const fresh = browser.split("/").at(-1)!;
    expect(fresh).not.toBe(old);
    expect(oneClick.split("/").at(-1)).toBe(fresh);
    expect(verifyUnsubscribe(old)).toEqual(parsed);
    expect(verifyUnsubscribe(fresh)).toEqual(parsed);
    expect(verifyOpen(pixel)).toEqual({ messageId: MSG });
    expect(signOpen(MSG)).toBe(pixel);

    vi.setSystemTime(new Date(cutoff));
    expect(verifyUnsubscribe(old)).toBeNull();
    expect(verifyUnsubscribe(fresh)).toEqual(parsed);

    vi.setSystemTime(new Date("2026-12-31T23:59:59.999Z"));
    delete process.env.UNSUBSCRIBE_SIGNING_SECRET;
    process.env.UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS = next;
    expect(signUnsubscribe(ORG, CONTACT)).toBe(old);
    expect(verifyUnsubscribe(fresh)).toEqual(parsed);
    expect(verifyUnsubscribe(old)).toEqual(parsed);
  });

  test.each([undefined, "not a date", "2027-01-01T00:00:00", "2027-02-30T00:00:00Z"])(
    "refuses the old key when the cutoff %j is missing or invalid",
    (cutoff) => {
      const old = signUnsubscribe(ORG, CONTACT);
      process.env.UNSUBSCRIBE_SIGNING_SECRET = "t".repeat(40);
      process.env.UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS = SECRET;
      if (cutoff) process.env.UNSUBSCRIBE_SIGNING_READ_UNTIL = cutoff;
      expect(verifyUnsubscribe(old)).toBeNull();
      expect(verifyUnsubscribe(signUnsubscribe(ORG, CONTACT))).toEqual({ orgId: ORG, contactId: CONTACT });
    },
  );
});

describe("versioned unsubscribe tokens", () => {
  const start = Date.UTC(2026, 9, 1, 12);
  const day = 24 * 60 * 60 * 1000;
  const expiry = start + 365 * day;
  const claims = { orgId: ORG, contactId: CONTACT };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
  });

  test("legacy issuance is the default and both readers accept the originally delivered links", () => {
    const legacy = signUnsubscribe(ORG, CONTACT);
    expect(legacy.split(".")).toHaveLength(3);

    process.env.UNSUBSCRIBE_TOKEN_FORMAT = "v2";
    const { browser, oneClick } = unsubscribeUrls("https://a.example.test", ORG, CONTACT);
    const token = browser.split("/").at(-1)!;
    expect(browser).toBe(`https://a.example.test/unsubscribe/${token}`);
    expect(oneClick).toBe(`https://a.example.test/api/unsubscribe/${token}`);
    expect(token.split(".").slice(0, 4)).toEqual(["v2", ORG, CONTACT, String(expiry)]);
    expect(verifyUnsubscribe(legacy)).toEqual(claims);
    expect(verifyUnsubscribe(token)).toEqual(claims);

    process.env.UNSUBSCRIBE_TOKEN_FORMAT = "legacy";
    expect(signUnsubscribe(ORG, CONTACT)).toBe(legacy);
    vi.setSystemTime(expiry - 1);
    expect(verifyUnsubscribe(token)).toEqual(claims);
    vi.setSystemTime(expiry);
    expect(verifyUnsubscribe(token)).toBeNull();
    expect(verifyUnsubscribe(legacy)).toEqual(claims);
  });

  test.each([
    ["the key cutoff", start + day, start + day],
    ["the token expiry", expiry + day, expiry],
  ])("v2 under the verify-only key is limited by %s", (_label, cutoff, bound) => {
    process.env.UNSUBSCRIBE_TOKEN_FORMAT = "v2";
    const token = signUnsubscribe(ORG, CONTACT);
    process.env.UNSUBSCRIBE_TOKEN_FORMAT = "legacy";
    const legacy = signUnsubscribe(ORG, CONTACT);
    process.env.UNSUBSCRIBE_SIGNING_SECRET = "t".repeat(40);
    process.env.UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS = SECRET;
    process.env.UNSUBSCRIBE_SIGNING_READ_UNTIL = new Date(cutoff).toISOString();
    const fresh = signUnsubscribe(ORG, CONTACT);
    vi.setSystemTime(bound - 1);
    expect(verifyUnsubscribe(token)).toEqual(claims);
    expect(verifyUnsubscribe(legacy)).toEqual(claims);
    vi.setSystemTime(bound);
    expect(verifyUnsubscribe(token)).toBeNull();
    expect(verifyUnsubscribe(legacy)).toEqual(bound === cutoff ? null : claims);
    expect(verifyUnsubscribe(fresh)).toEqual(claims);
    vi.setSystemTime(cutoff);
    expect(verifyUnsubscribe(legacy)).toBeNull();
  });

  test("binds the signature to the version, expiry and unsubscribe purpose", () => {
    const legacy = signUnsubscribe(ORG, CONTACT);
    process.env.UNSUBSCRIBE_TOKEN_FORMAT = "v2";
    const versioned = signUnsubscribe(ORG, CONTACT);
    const payload = `v2.${ORG}.${CONTACT}.${expiry}`;
    const token = (key: string | Buffer) => `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;
    const derive = (purpose: string) => createHmac("sha256", SECRET).update(purpose).digest();
    expect(versioned).toBe(token(derive("demail:unsubscribe-link:v1")));
    expect(verifyUnsubscribe(token(SECRET))).toBeNull();
    expect(verifyUnsubscribe(token(derive("demail:tracking:v1")))).toBeNull();
    expect(verifyUnsubscribe(`${payload}.${legacy.split(".").at(-1)}`)).toBeNull();
    expect(verifyUnsubscribe(`${ORG}.${CONTACT}.${versioned.split(".").at(-1)}`)).toBeNull();
    expect(verifyUnsubscribe(versioned.replace(String(expiry), String(expiry + 1)))).toBeNull();
    expect(verifyUnsubscribe(versioned.replace(/^v2/, "v3"))).toBeNull();
    expect(verifyUnsubscribe(`${versioned}\n`)).toBeNull();
  });
});

describe("tracking tokens", () => {
  test("open token round trips and is bound to the message", () => {
    expect(verifyOpen(signOpen(MSG))).toEqual({ messageId: MSG });
    expect(verifyOpen(`${CONTACT}.${signOpen(MSG).split(".")[1]}`)).toBeNull();
  });
  test("click token round trips any URL, including query strings and non-ASCII", () => {
    for (const url of ["https://acme.com/a?b=1&c=d#e", "https://acme.com/árvíz?x=ő"]) expect(verifyClick(signClick(MSG, url))).toEqual({ messageId: MSG, url });
  });
  test("changing the destination of a click token is refused", () => {
    const [id, , sig] = signClick(MSG, "https://acme.com").split(".");
    const forged = Buffer.from("https://evil.test", "utf8").toString("base64url");
    expect(verifyClick(`${id}.${forged}.${sig}`)).toBeNull();
  });
  test("an open token never verifies as a click and a click never as an open", () => {
    const [id, sig] = signOpen(MSG).split(".");
    expect(verifyClick(`${id}.${Buffer.from("https://x.test").toString("base64url")}.${sig}`)).toBeNull();
    expect(verifyOpen(signClick(MSG, "https://x.test"))).toBeNull();
  });
  test("a tracking token is not an unsubscribe token", () => {
    expect(verifyUnsubscribe(signOpen(MSG))).toBeNull();
  });
  test("tracking tokens depend on the secret", () => {
    const t = signOpen(MSG);
    process.env.UNSUBSCRIBE_SECRET = "t".repeat(40);
    expect(verifyOpen(t)).toBeNull();
  });
  test("malformed tokens are refused", () => {
    for (const t of ["", "x", `${MSG}`, `${MSG}.a.b.c`, `bad.${"a".repeat(43)}`]) {
      expect(verifyOpen(t)).toBeNull();
      expect(verifyClick(t)).toBeNull();
    }
  });
  test("URLs use the public app URL without a double slash", () => {
    expect(openUrl(MSG)).toBe(`https://app.example.com/api/t/o/${signOpen(MSG)}`);
    expect(clickUrl(MSG, "https://x.test")).toBe(`https://app.example.com/api/t/c/${signClick(MSG, "https://x.test")}`);
  });
});

describe("own-reader marker", () => {
  test("only the marker derived from the secret counts, and a missing cookie does not", async () => {
    const marker = await readerMarker(SECRET);
    expect(await isOwnReader(marker)).toBe(true);
    expect(await isOwnReader(undefined)).toBe(false);
    expect(await isOwnReader("")).toBe(false);
    expect(await isOwnReader(marker.slice(0, -1) + (marker.endsWith("a") ? "b" : "a"))).toBe(false);
  });
  test("the marker changes with the secret", async () => {
    expect(await readerMarker(SECRET)).not.toBe(await readerMarker("t".repeat(40)));
  });
});

// Go unsublink behaviour demail-next does not have; see docs/port-map/TEST_GAPS.md.
describe("gaps: unsubscribe links", () => {
  test.todo("TestTicketsAreShortAndTellThemselvesApartFromSignedTokens: 22 character tickets, IsTicket false for a signed token");
});
