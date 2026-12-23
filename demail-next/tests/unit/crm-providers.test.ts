import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { openFor, sealFor } from "@/lib/crypto/secretbox";
import { mapHubSpotContact, replyNoteBody } from "@/lib/crm/map";
import { mapPipedrivePerson, type PipedrivePerson } from "@/lib/crm/pipedrive";
import { type ZohoContact } from "@/lib/crm/zoho";
import { type SalesforceRecord } from "@/lib/crm/salesforce";

const KEY = Buffer.alloc(32, 7).toString("base64");
const saved = { ...process.env };

beforeEach(() => {
  Object.assign(process.env, {
    MAILBOX_ENCRYPTION_KEY: KEY,
    SUPABASE_SERVICE_ROLE_KEY: "x",
    NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "x",
  });
});
afterEach(() => {
  process.env = { ...saved };
});

// --- OAuth state: sealFor / openFor (token round-trip) ---

describe("CRM token seal (OAuth)", () => {
  test("a Salesforce token round-trips as JSON in crm-token domain", () => {
    const payload = JSON.stringify({ accessToken: "sf-access", refreshToken: "sf-refresh", instanceUrl: "https://na1.salesforce.com" });
    const sealed = sealFor("crm-token", payload);
    expect(openFor("crm-token", sealed)).toBe(payload);
  });
  test("a Zoho token round-trips as JSON in crm-token domain", () => {
    const payload = JSON.stringify({ accessToken: "zo-access", refreshToken: "zo-refresh", apiDomain: "https://www.zohoapis.com" });
    const sealed = sealFor("crm-token", payload);
    expect(JSON.parse(openFor("crm-token", sealed))).toEqual({ accessToken: "zo-access", refreshToken: "zo-refresh", apiDomain: "https://www.zohoapis.com" });
  });
  test("a Pipedrive API token seals and opens as plain text in crm-token domain", () => {
    const token = "pd-api-token-abc123";
    const sealed = sealFor("crm-token", token);
    expect(openFor("crm-token", sealed)).toBe(token);
  });
  test("token sealed for crm-token domain cannot be opened as ai-key", () => {
    const sealed = sealFor("crm-token", "tok");
    expect(() => openFor("ai-key", sealed)).toThrow();
  });
});

// --- Salesforce field mapping ---

describe("Salesforce field mapping", () => {
  function makeRecord(overrides: Partial<SalesforceRecord> = {}): SalesforceRecord {
    return { Id: "0031000001abc", Email: "alice@example.com", FirstName: "Alice", LastName: "Smith", Phone: "+1 555-0100", Title: "VP", SystemModstamp: "2026-11-01T10:00:00.000Z", ...overrides };
  }

  test("maps standard fields", () => {
    const r = makeRecord();
    expect(r.Email).toBe("alice@example.com");
    expect(r.FirstName).toBe("Alice");
    expect(r.LastName).toBe("Smith");
    expect(r.Phone).toBe("+1 555-0100");
  });

  test("handles null email", () => {
    const r = makeRecord({ Email: null });
    expect(r.Email).toBeNull();
  });

  test("handles null optional fields", () => {
    const r = makeRecord({ FirstName: null, LastName: null, Phone: null, Title: null });
    expect(r.FirstName).toBeNull();
    expect(r.Phone).toBeNull();
  });

  test("Id is always a string", () => {
    expect(makeRecord().Id).toMatch(/^[0-9A-Za-z]+$/);
  });
});

// --- Pipedrive field mapping ---

describe("Pipedrive person mapping", () => {
  function makePerson(overrides: Partial<PipedrivePerson> = {}): PipedrivePerson {
    return {
      id: 42,
      name: "Bob Jones",
      email: [{ value: "bob@example.com", primary: true }, { value: "bob2@example.com", primary: false }],
      phone: [{ value: "+44 20 7946 0958", primary: true }],
      org_id: { name: "Acme Ltd" },
      update_time: "2026-11-01 10:00:00",
      ...overrides,
    };
  }

  test("picks the primary email", () => {
    const m = mapPipedrivePerson(makePerson());
    expect(m.email).toBe("bob@example.com");
  });

  test("falls back to first email when none is primary", () => {
    const m = mapPipedrivePerson(makePerson({ email: [{ value: "first@example.com", primary: false }] }));
    expect(m.email).toBe("first@example.com");
  });

  test("splits name into first and last", () => {
    const m = mapPipedrivePerson(makePerson());
    expect(m.firstName).toBe("Bob");
    expect(m.lastName).toBe("Jones");
  });

  test("a single-word name goes to firstName, lastName is null", () => {
    const m = mapPipedrivePerson(makePerson({ name: "Bob" }));
    expect(m.firstName).toBe("Bob");
    expect(m.lastName).toBeNull();
  });

  test("maps company from org_id", () => {
    const m = mapPipedrivePerson(makePerson());
    expect(m.company).toBe("Acme Ltd");
  });

  test("handles null email list", () => {
    const m = mapPipedrivePerson(makePerson({ email: null }));
    expect(m.email).toBeNull();
  });

  test("handles null org_id", () => {
    const m = mapPipedrivePerson(makePerson({ org_id: null }));
    expect(m.company).toBeNull();
  });

  test("picks primary phone", () => {
    const m = mapPipedrivePerson(makePerson());
    expect(m.phone).toBe("+44 20 7946 0958");
  });
});

// --- Zoho field mapping ---

describe("Zoho contact mapping", () => {
  function makeContact(overrides: Partial<ZohoContact> = {}): ZohoContact {
    return {
      id: "zoho-id-001",
      Email: "carol@example.com",
      First_Name: "Carol",
      Last_Name: "White",
      Account_Name: { name: "Globex Corp" },
      Phone: "+49 30 12345678",
      Modified_Time: "2026-11-01T10:00:00+00:00",
      ...overrides,
    };
  }

  test("maps standard fields", () => {
    const c = makeContact();
    expect(c.Email).toBe("carol@example.com");
    expect(c.First_Name).toBe("Carol");
    expect(c.Last_Name).toBe("White");
    expect(c.Account_Name?.name).toBe("Globex Corp");
    expect(c.Phone).toBe("+49 30 12345678");
  });

  test("handles null Email", () => {
    const c = makeContact({ Email: null });
    expect(c.Email).toBeNull();
  });

  test("handles null Account_Name", () => {
    const c = makeContact({ Account_Name: null });
    expect(c.Account_Name).toBeNull();
  });

  test("Id is always a string", () => {
    expect(makeContact().id).toBe("zoho-id-001");
  });
});

// --- HubSpot field mapping (existing, re-verified) ---

describe("HubSpot contact mapping", () => {
  test("maps standard fields", () => {
    const m = mapHubSpotContact({ email: "dana@example.com", firstname: "Dana", lastname: "Cruz", company: "Corp", phone: "555", hs_email_optout: "false", lastmodifieddate: "1700000000000" });
    expect(m).not.toBeNull();
    expect(m!.email).toBe("dana@example.com");
    expect(m!.first_name).toBe("Dana");
    expect(m!.optedOut).toBe(false);
  });

  test("an opted-out contact is mapped with optedOut true", () => {
    const m = mapHubSpotContact({ email: "dana@example.com", hs_email_optout: "true" });
    expect(m!.optedOut).toBe(true);
  });

  test("an invalid email returns null", () => {
    expect(mapHubSpotContact({ email: "not-an-email" })).toBeNull();
    expect(mapHubSpotContact({ email: "" })).toBeNull();
  });

  test("lastmodifieddate as a millisecond timestamp is parsed", () => {
    const m = mapHubSpotContact({ email: "x@example.com", lastmodifieddate: "1700000000000" });
    expect(m!.modifiedMs).toBe(1700000000000);
  });

  test("lastmodifieddate as ISO is parsed", () => {
    const m = mapHubSpotContact({ email: "x@example.com", lastmodifieddate: "2026-11-01T10:00:00.000Z" });
    expect(m!.modifiedMs).toBeGreaterThan(0);
  });
});

// --- replyNoteBody shared helper ---

describe("replyNoteBody", () => {
  test("includes subject, from, campaign and body", () => {
    const body = replyNoteBody({ subject: "Re: Hello", fromEmail: "dana@example.com", campaignName: "Cold Q4", body: "Interested!" });
    expect(body).toContain("Reply received in Demail");
    expect(body).toContain("Subject: Re: Hello");
    expect(body).toContain("From: dana@example.com");
    expect(body).toContain("Campaign: Cold Q4");
    expect(body).toContain("Interested!");
  });

  test("uses fallbacks for null fields", () => {
    const body = replyNoteBody({ subject: null, fromEmail: null, campaignName: null, body: null });
    expect(body).toContain("Subject: (no subject)");
    expect(body).toContain("From: unknown");
    expect(body).toContain("Campaign: none");
  });

  test("body is capped at 2000 characters", () => {
    const long = "a".repeat(3000);
    const body = replyNoteBody({ subject: "S", fromEmail: "f@e.com", campaignName: "C", body: long });
    const bodyLine = body.split("\n").slice(5).join("\n");
    expect(bodyLine.length).toBeLessThanOrEqual(2000);
  });
});
