import { beforeEach, describe, expect, test } from "vitest";
import { canSeal, open, openFor, seal, sealFor } from "@/lib/crypto/secretbox";

const keyA = Buffer.alloc(32, 1).toString("base64");
const keyB = Buffer.alloc(32, 2).toString("base64");

beforeEach(() => {
  process.env.MAILBOX_ENCRYPTION_KEY = keyA;
  delete process.env.MAILBOX_ENCRYPTION_KEY_PREVIOUS;
});

describe("seal and open", () => {
  test("round trips text, including non-ASCII", () => {
    for (const v of ["", "hunter2", "árvíztűrő tükörfúrógép 🙂"]) expect(open(seal(v))).toBe(v);
  });
  test("layout is v1.<iv>.<tag>.<ciphertext>, base64url", () => {
    const parts = seal("x").split(".");
    expect(parts[0]).toBe("v1");
    expect(parts).toHaveLength(4);
    for (const p of parts.slice(1)) expect(p).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(parts[1], "base64url")).toHaveLength(12);
    expect(Buffer.from(parts[2], "base64url")).toHaveLength(16);
  });
  test("the same text seals differently each time", () => {
    expect(seal("same")).not.toBe(seal("same"));
  });
  test("a changed byte in the ciphertext or the tag is refused", () => {
    const [v, iv, tag, ct] = seal("secret").split(".");
    const flip = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
    expect(() => open([v, iv, tag, flip(ct)].join("."))).toThrow();
    expect(() => open([v, iv, flip(tag), ct].join("."))).toThrow();
  });
  test("an unknown version or a short value is refused", () => {
    expect(() => open("v2.a.b.c")).toThrow("Unsupported sealed value");
    expect(() => open("v1.a.b")).toThrow("Unsupported sealed value");
  });
  test("another key cannot open it", () => {
    const sealed = seal("secret");
    process.env.MAILBOX_ENCRYPTION_KEY = keyB;
    expect(() => open(sealed)).toThrow();
  });
  test("a rotated key opens old values through the previous key", () => {
    const sealed = seal("secret");
    process.env.MAILBOX_ENCRYPTION_KEY = keyB;
    process.env.MAILBOX_ENCRYPTION_KEY_PREVIOUS = keyA;
    expect(open(sealed)).toBe("secret");
  });
  test("a key that is not 32 bytes is refused", () => {
    process.env.MAILBOX_ENCRYPTION_KEY = Buffer.alloc(16).toString("base64");
    expect(() => seal("x")).toThrow("must be 32 bytes");
  });
  test("no key: seal and open throw and canSeal is false", () => {
    const sealed = seal("x");
    delete process.env.MAILBOX_ENCRYPTION_KEY;
    expect(canSeal()).toBe(false);
    expect(() => seal("x")).toThrow("MAILBOX_ENCRYPTION_KEY is not set");
    expect(() => open(sealed)).toThrow("MAILBOX_ENCRYPTION_KEY is not set");
  });
  test("a blank key counts as unset", () => {
    process.env.MAILBOX_ENCRYPTION_KEY = "";
    expect(canSeal()).toBe(false);
  });
});

describe("sealFor and openFor (key domains)", () => {
  test("round trips per domain", () => {
    for (const d of ["ai-key", "crm-token", "enrichment-key"] as const) expect(openFor(d, sealFor(d, "tok"))).toBe("tok");
  });
  test("a value sealed for one domain never opens as another", () => {
    const sealed = sealFor("ai-key", "tok");
    expect(() => openFor("crm-token", sealed)).toThrow();
    expect(() => openFor("enrichment-key", sealed)).toThrow();
  });
  test("a mailbox value is not a domain value and the other way round", () => {
    expect(() => openFor("ai-key", seal("tok"))).toThrow("Unsupported sealed value");
    expect(() => open(sealFor("ai-key", "tok"))).toThrow("Unsupported sealed value");
  });
  test("a rotated key opens domain values through the previous key", () => {
    const sealed = sealFor("crm-token", "tok");
    process.env.MAILBOX_ENCRYPTION_KEY = keyB;
    process.env.MAILBOX_ENCRYPTION_KEY_PREVIOUS = keyA;
    expect(openFor("crm-token", sealed)).toBe("tok");
  });
});
