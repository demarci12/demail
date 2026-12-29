import { expect, test, vi } from "vitest";
import { partitionImport, rejectionReport } from "@/lib/import-rows";
import { BATCH_BYTES, continueImport, fingerprint, planImport } from "@/lib/contact-import-plan";

const start = { id: "job", label_id: null, next_batch: 0, created: 0, updated: 0, skipped: 0, blocked: 0, tagged: 0 };

test("plans opt-outs first and hashes reproducible bounded UTF-8 batches", async () => {
  const block = Array.from({length:501}, (_, i) => i + "@example.org");
  const rows = Array.from({length:300}, (_, i) => ({ email: i+"@test.org", custom: { city: "ő".repeat(900) } }));
  const plan = await planImport(block, rows);
  expect(await planImport(block, rows)).toEqual(plan);
  expect(plan.blocks).toBe(2);
  expect(plan.batches.map(b => JSON.parse(b).kind)).toEqual(["block","block","contacts","contacts"]);
  expect(JSON.parse(plan.batches[0]).rows).toHaveLength(500);
  expect(plan.batches.slice(2).flatMap(b => JSON.parse(b).rows)).toEqual(rows);
  for (const [i, body] of plan.batches.entries()) {
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(BATCH_BYTES);
    expect(await fingerprint(new TextEncoder().encode(body))).toBe(plan.hashes[i]);
  }
  await expect(planImport([], [])).rejects.toThrow(RangeError);
  await expect(planImport([], [{ company: "a".repeat(BATCH_BYTES) }])).rejects.toThrow(RangeError);
});

test("pause settles the in-flight batch and resume accepts progress from another tab", async () => {
  const batches = ["a","b","c"];
  let paused = false;
  const report = vi.fn();
  const apply = vi.fn(async (index:number, body:string) => {
    expect(body).toBe(batches[index]);
    paused = true;
    return { ...start, next_batch: index ? 3 : 1 };
  });
  const first = await continueImport(start,batches,()=>paused,apply,report);
  expect(first.next_batch).toBe(1);
  paused = false;
  const last = await continueImport(first,batches,()=>paused,apply,report);
  expect(last.next_batch).toBe(3);
  expect(await continueImport(last,batches,()=>false,apply,report)).toEqual(last);
  expect(apply.mock.calls).toEqual([[0,"a"],[1,"b"]]);
  expect(report).toHaveBeenLastCalledWith(last);
  for (const next of [start,{...start,next_batch:4},{...start,id:"other",next_batch:1}]) {
    await expect(continueImport(start,batches,()=>false,async()=>next,report)).rejects.toThrow("Invalid checkpoint");
  }
});

test("isolates oversized mapped fields before committing and escapes rejected rows for Excel", () => {
  const ok = { email:"a@example.org", company:"x".repeat(200) };
  const wide = { email:"b@example.org", custom:{city:"ő".repeat(1001)} };
  const invalid = { email:"=2+2", company:"@name", first_name:"Ana" };
  const { valid,rejected } = partitionImport([ok,wide,invalid,{}]);
  expect(valid).toEqual([ok]);
  expect(rejected.map(item => item.reason)).toEqual(["field_too_long","invalid_email","invalid_email"]);
  const report = rejectionReport(rejected,"hu");
  expect(report.startsWith("\uFEFFreason;email;")).toBe(true);
  expect(report).toContain("'=2+2");
  expect(report).toContain("'@name");
  expect(report).not.toContain(ok.email);
  expect(rejectionReport(rejected,"en")).toContain("reason,email,");
});
