import { expect, test } from "vitest";
import { audienceReview } from "@/lib/campaign-audience";
import { reviewCopy } from "@/lib/campaign-copy-review";
import { stepFields, parseStepFields } from "@/lib/campaign-step-fields";
import { planCampaignSequence } from "@/lib/campaign-brief";
import { assignmentProblem, campaignProviderProblem, senderIssue } from "@/lib/send/provider-policy";

test("form steps validate required fields and normalize valid units", () => {
  const form = new FormData();
  expect(stepFields("email", form)).toBeNull();
  form.set("subject", " Hello ");
  expect(stepFields("email", form)).toBeNull();
  form.set("body_plain", "   ");
  expect(stepFields("email", form)).toBeNull();
  form.set("body_plain", "Body");
  form.set("name", " First ");
  expect(stepFields("email", form)).toMatchObject({ name: "First", subject: "Hello", body_plain: "Body", wait_seconds: null });
  expect(stepFields("wait", form)).toBeNull();
  form.set("amount", "2");
  expect(stepFields("wait", form)).toBeNull();
  for (const [unit, seconds] of [["minutes",120],["hours",7200],["days",172800]] as const) {
    form.set("unit", unit);
    expect(stepFields("wait", form)).toMatchObject({ wait_seconds: seconds, body_plain: null, subject: null });
  }
  for (const amount of [0, -1, 0.1, 366]) expect(parseStepFields("wait", { amount, unit: "days" })).toBeNull();
});

test("malformed recipients fail closed and active variants have stable label order", () => {
  expect(audienceReview(1, [{ contact_id: null }])).toBeNull();
  const variants = ["Z", "C", "B"].map(label => ({ id: label, label, active: label !== "C", subject: "Hello", body_plain: "Body" }));
  const rows = reviewCopy({ data: [{ id: "s", name: null, subject: null, body_plain: null, body_html: null,
    campaign_step_variants: variants }], count: 1, error: null });
  expect(rows?.[0].variants.map(v => v.label)).toEqual(["B", "Z"]);
});

test("copy warnings preserve an editable plan but broken codes stop it", () => {
  const request = { locale: "en", goal: "meeting" } as const;
  const { fields } = planCampaignSequence(request);
  const plan = (value: string) => planCampaignSequence({ ...request, answers: fields.map(field => ({ field, value })) });
  expect(plan("20% growth")).toMatchObject({ status: "review_copy" });
  expect(plan("{{broken")).toMatchObject({ status: "needs_input", steps: [] });
});

test("incomplete sender reads never imply a compatible sender", async () => {
  const row = { provider: "smtp", mailbox_servers: [{ smtp_host: "smtp.example.test" }] };
  expect(campaignProviderProblem([{ mailboxes: row }], 1)).toBeNull();
  expect(campaignProviderProblem([{ mailboxes: row }], 2)).toContain("verify");
  expect(senderIssue(campaignProviderProblem([{}], 1))).toBe("check_settings");
  for (const data of [null, []]) {
    expect(await assignmentProblem(["box"], async () => ({ data, error: null }))).toContain("verify");
  }
});
