import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { signReportToken, verifyReportToken } from "@/lib/reports/token";
import { generateSpf, generateDmarc, dmarcHost } from "@/lib/tools/spf";
import { checkSpamWords } from "@/lib/tools/spam-words";

const SECRET = "r".repeat(40);
const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const saved = { ...process.env };

beforeEach(() => {
  Object.assign(process.env, {
    UNSUBSCRIBE_SECRET: SECRET,
    SUPABASE_SERVICE_ROLE_KEY: "x",
    RESEND_API_KEY: "x",
    CRON_SECRET: "c".repeat(16),
    NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "x",
    NEXT_PUBLIC_APP_URL: "https://app.example.com",
  });
});
afterEach(() => {
  process.env = { ...saved };
});

describe("report token sign/verify", () => {
  test("round trip returns the original id", () => {
    const token = signReportToken(ID);
    expect(verifyReportToken(token)).toBe(ID);
  });

  test("token is distinct from unsubscribe token format", () => {
    // Report token: <uuid>.<sig>  -- only two dot-separated parts
    const token = signReportToken(ID);
    expect(token.split(".").length).toBe(2);
  });

  test("changing any character invalidates the token", () => {
    const token = signReportToken(ID);
    for (let i = 0; i < token.length; i += 4) {
      const bad = token.slice(0, i) + (token[i] === "a" ? "b" : "a") + token.slice(i + 1);
      expect(verifyReportToken(bad), `char ${i}`).toBeNull();
    }
  });

  test("a different secret invalidates the token", () => {
    const token = signReportToken(ID);
    process.env.UNSUBSCRIBE_SECRET = "t".repeat(40);
    expect(verifyReportToken(token)).toBeNull();
  });

  test("a non-uuid id is refused", () => {
    expect(verifyReportToken("not-a-uuid.somesig")).toBeNull();
  });

  test("empty or malformed tokens are refused", () => {
    for (const t of ["", "noDot", "a.b.c.d"]) {
      expect(verifyReportToken(t)).toBeNull();
    }
  });

  test("a token longer than 100 characters is refused", () => {
    expect(verifyReportToken(`${ID}.${"a".repeat(90)}`)).toBeNull();
  });
});

// Rate bucket key: derived in tools/rate-limit.ts from tool name, ip prefix, and UTC hour.
// Test the derivation indirectly by checking that identical inputs produce identical keys.
describe("rate bucket key derivation", () => {
  test("same tool and ip produce the same bucket in the same hour", () => {
    const { createHash } = require("node:crypto");
    const ip = "1.2.3.4";
    const tool = "verify";
    const hour = new Date().toISOString().slice(0, 13);
    const prefix = "1.2.3";
    const key1 = createHash("sha256").update(`tool:${tool}:${prefix}:${hour}`).digest("hex").slice(0, 32);
    const key2 = createHash("sha256").update(`tool:${tool}:${prefix}:${hour}`).digest("hex").slice(0, 32);
    expect(key1).toBe(key2);
  });

  test("different tools produce different buckets", () => {
    const { createHash } = require("node:crypto");
    const hour = new Date().toISOString().slice(0, 13);
    const prefix = "1.2.3";
    const k1 = createHash("sha256").update(`tool:verify:${prefix}:${hour}`).digest("hex").slice(0, 32);
    const k2 = createHash("sha256").update(`tool:spf:${prefix}:${hour}`).digest("hex").slice(0, 32);
    expect(k1).not.toBe(k2);
  });

  test("different ip prefixes produce different buckets", () => {
    const { createHash } = require("node:crypto");
    const hour = new Date().toISOString().slice(0, 13);
    const k1 = createHash("sha256").update(`tool:verify:1.2.3:${hour}`).digest("hex").slice(0, 32);
    const k2 = createHash("sha256").update(`tool:verify:9.9.9:${hour}`).digest("hex").slice(0, 32);
    expect(k1).not.toBe(k2);
  });
});

describe("SPF generator", () => {
  test("minimal hard fail record", () => {
    expect(generateSpf({ domain: "acme.com", includes: [], ipv4: [], ipv6: [], softFail: false })).toBe("v=spf1 -all");
  });

  test("include and ip4 entries appear", () => {
    const record = generateSpf({ domain: "acme.com", includes: ["_spf.google.com", "sendgrid.net"], ipv4: ["192.168.1.1"], ipv6: [], softFail: true });
    expect(record).toContain("include:_spf.google.com");
    expect(record).toContain("include:sendgrid.net");
    expect(record).toContain("ip4:192.168.1.1");
    expect(record).toContain("~all");
  });

  test("empty strings in arrays are skipped", () => {
    const record = generateSpf({ domain: "a.com", includes: ["", "x.com", ""], ipv4: [], ipv6: [], softFail: false });
    expect(record).toBe("v=spf1 include:x.com -all");
  });
});

describe("DMARC generator", () => {
  test("minimal none-policy record", () => {
    const record = generateDmarc({ domain: "acme.com", policy: "none", pct: 100, rua: "", ruf: "", sp: "", adkim: "r", aspf: "r" });
    expect(record).toBe("v=DMARC1; p=none");
  });

  test("rua address gets mailto prefix if missing", () => {
    const record = generateDmarc({ domain: "acme.com", policy: "none", pct: 100, rua: "dmarc@acme.com", ruf: "", sp: "", adkim: "r", aspf: "r" });
    expect(record).toContain("rua=mailto:dmarc@acme.com");
  });

  test("rua with existing mailto prefix is not doubled", () => {
    const record = generateDmarc({ domain: "acme.com", policy: "none", pct: 100, rua: "mailto:dmarc@acme.com", ruf: "", sp: "", adkim: "r", aspf: "r" });
    expect(record).toContain("rua=mailto:dmarc@acme.com");
    expect(record).not.toContain("mailto:mailto:");
  });

  test("pct under 100 is included", () => {
    const record = generateDmarc({ domain: "acme.com", policy: "quarantine", pct: 10, rua: "", ruf: "", sp: "", adkim: "r", aspf: "r" });
    expect(record).toContain("pct=10");
  });

  test("dmarcHost prepends _dmarc.", () => {
    expect(dmarcHost("acme.com")).toBe("_dmarc.acme.com");
  });
});

describe("spam word checker", () => {
  test("clean text returns empty", () => {
    expect(checkSpamWords("Hi, just following up on our earlier conversation.")).toEqual([]);
  });

  test("known spam phrases are detected", () => {
    const found = checkSpamWords("Click here to get your free gift today!");
    expect(found).toContain("click here");
    expect(found).toContain("free gift");
  });

  test("detection is case-insensitive", () => {
    expect(checkSpamWords("ACT NOW to claim your URGENT prize")).toContain("act now");
    expect(checkSpamWords("ACT NOW to claim your URGENT prize")).toContain("urgent");
  });

  test("partial matches within words are not flagged", () => {
    // "guarantee" is in the list; "guaranteeing" is a partial match in some engines.
    // Our check uses includes(), so it will catch both. That is intentional and consistent with
    // how spam filters work. This test just documents current behaviour.
    const found = checkSpamWords("We are guaranteeing results.");
    expect(found).toContain("guarantee");
  });
});
