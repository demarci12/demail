import { describe, expect, test } from "vitest";
import { runWaterfall, type Found, type WaterfallProvider } from "@/lib/enrichment/waterfall";
import { decide } from "@/lib/enrichment/consensus";
import { cleanEmail, cleanPhone } from "@/lib/enrichment/shared";

const person = { firstName: "Ada", lastName: "Lovelace", company: "Acme", domain: "acme.com" };
const log: string[] = [];
let budget = Infinity;
const fake = (label: string, fields: ("email" | "phone")[], answer: Found | "throw"): WaterfallProvider => ({
  label,
  fields,
  reserve: async () => budget-- > 0,
  find: async () => {
    log.push(label);
    if (answer === "throw") throw new Error("boom");
    return answer;
  },
});
const reset = () => {
  log.length = 0;
  budget = Infinity;
};

describe("waterfall", () => {
  test("the first provider with an answer stops the chain for that field", async () => {
    reset();
    const r = await runWaterfall([fake("a", ["email"], { email: "ada@acme.com" }), fake("b", ["email"], { email: "other@acme.com" })], person, ["email"]);
    expect(log).toEqual(["a"]);
    expect(r.found.email).toEqual({ value: "ada@acme.com", source: "a" });
    expect(r.calls).toBe(1);
  });
  test("nothing found moves on in list order; a failing provider counts and moves on", async () => {
    reset();
    const r = await runWaterfall([fake("a", ["email"], {}), fake("b", ["email"], "throw"), fake("c", ["email", "phone"], { email: "x@acme.com", phone: "+36 1 234 5678" })], person, ["email", "phone"]);
    expect(log).toEqual(["a", "b", "c"]);
    expect(r.failures).toBe(1);
    expect(r.found.phone?.source).toBe("c");
  });
  test("a provider that cannot supply a wanted field is not called", async () => {
    reset();
    await runWaterfall([fake("mail-only", ["email"], { email: "a@acme.com" }), fake("both", ["email", "phone"], { phone: "+3612345678" })], person, ["phone"]);
    expect(log).toEqual(["both"]);
  });
  test("a provider that found everything ends the chain", async () => {
    reset();
    await runWaterfall([fake("both", ["email", "phone"], { email: "a@acme.com", phone: "+3612345678" }), fake("later", ["email", "phone"], {})], person, ["email", "phone"]);
    expect(log).toEqual(["both"]);
  });
  test("the cap stops the run before another call is made", async () => {
    reset();
    budget = 1;
    const r = await runWaterfall([fake("a", ["email"], {}), fake("b", ["email"], { email: "z@acme.com" })], person, ["email"]);
    expect(log).toEqual(["a"]);
    expect(r.capped).toBe(true);
    expect(r.found.email).toBeUndefined();
  });
});

describe("consensus", () => {
  test("agreeing votes decide", () => {
    expect(decide("valid", ["valid", "valid"])?.status).toBe("valid");
    expect(decide("valid", ["valid", "valid", "valid"])?.votes).toBe(3);
    expect(decide("valid", ["invalid", "invalid"])?.status).toBe("invalid");
  });
  test("a catch-all vote makes it risky and flags catch-all", () => {
    expect(decide("valid", ["valid", "catch_all"])?.status).toBe("risky");
    expect(decide("valid", ["valid", "catch_all"])?.catchAll).toBe(true);
  });
  test("disagreement is risky", () => expect(decide("valid", ["valid", "invalid", "valid"])?.status).toBe("risky"));
  test("one conclusive vote is not consensus", () => {
    expect(decide("valid", ["valid", "unknown"])).toBeNull();
    expect(decide("valid", ["unknown", "unknown", "unknown"])).toBeNull();
  });
  test("a built-in invalid is never upgraded and risky never becomes valid", () => {
    expect(decide("invalid", ["valid", "valid", "valid"])).toBeNull();
    expect(decide("risky", ["valid", "valid"])?.status).toBe("risky");
  });
  test("an unknown built-in result can be settled by the votes", () => expect(decide("unknown", ["valid", "valid"])?.status).toBe("valid"));
});

describe("value cleaning", () => {
  test("cleanEmail", () => {
    expect(cleanEmail(" Ada@Acme.com ")).toBe("ada@acme.com");
    for (const bad of ["email_not_unlocked@domain.com", "a b@c.com", "<script>@x.com"]) expect(cleanEmail(bad)).toBeNull();
  });
  test("cleanPhone", () => {
    expect(cleanPhone("+36 1 234 5678")).toBe("+36 1 234 5678");
    expect(cleanPhone("123")).toBeNull();
    expect(cleanPhone("call me")).toBeNull();
  });
});
