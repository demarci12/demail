import { expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { hasDuplicateSpf, mergeSpf, recordsToPublish } from "@/lib/deliverability/dns";

const two = "v=spf1 include:amazonses.com ~all\nv=spf1 include:zohomail.eu include:AmazonSES.com -all";

test("two SPF records become one that keeps every sender once", () => {
  expect(hasDuplicateSpf(two)).toBe(true);
  expect(mergeSpf(two, null)).toBe("v=spf1 include:amazonses.com include:zohomail.eu ~all");
  expect(recordsToPublish("a.test", "google", "o@a.test", two).spf).toMatchObject({
    value: "v=spf1 include:amazonses.com include:zohomail.eu include:_spf.google.com ~all", note: "dns.spf.duplicate",
  });
});

test("a redirecting duplicate is explained, not merged", () => {
  expect(recordsToPublish("a.test", "other", "o@a.test", "v=spf1 redirect=b.test\nv=spf1 mx ~all").spf).toMatchObject({ value: null, note: "dns.spf.duplicateRedirect" });
});

test("a single record is treated as before", () => {
  expect(hasDuplicateSpf("v=spf1 mx ~all")).toBe(false);
  expect(recordsToPublish("a.test", "google", "o@a.test", "v=spf1 mx ~all").spf).toMatchObject({ value: "v=spf1 mx include:_spf.google.com ~all", note: "dns.spf.merged" });
  expect(recordsToPublish("a.test", "resend", "o@a.test", "v=spf1 mx ~all").spf).toMatchObject({ value: null, note: "dns.spf.resend" });
});
