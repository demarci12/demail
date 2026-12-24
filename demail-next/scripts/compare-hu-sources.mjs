#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const city = z.string().trim().min(1).max(80).transform(s =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g," "));
const business = z.strictObject({ id, city });
const today = new Date().toISOString().slice(0,10);
const reviewed = z.strictObject({
  review_ref: id, approved_for_comparison: z.literal(true),
  expires_exclusive: z.iso.date().refine(d => d > today),
});
const source = reviewed.extend({
  name: id, sample_cost_usd_cents: z.number().int().nonnegative(),
  rows: z.array(business.extend({
    verified_on: z.iso.date().refine(d => d <= today).nullable(),
    business_verified: z.boolean(),
  })).max(50000),
});
const schema = reviewed.extend({
  reference: z.array(business).min(2).max(50000),
  excluded: z.array(id).max(50000),
  max_age_days: z.number().int().min(1).max(365),
  sources: z.array(source).min(2).max(10),
});
function read() {
  try {
    return schema.parse(JSON.parse(readFileSync(process.argv[2], "utf8")));
  } catch {
    throw Error("Provide reviewed, unexpired comparison data in the format in PILOT_OPERATIONS.md");
  }
}
const input = read();
const skip = new Set(input.excluded);
const reference = new Map(input.reference.map(r => [r.id, r.city]));
if (reference.size !== input.reference.length || new Set(input.sources.map(s=>s.name)).size !== input.sources.length)
  throw Error("Duplicate reference ID or source name");
for (const key of skip) reference.delete(key);
const groups = {
  budapest: [...reference.keys()].filter(k=>reference.get(k)==="budapest"),
  regional: [...reference.keys()].filter(k=>reference.get(k)!=="budapest"),
};
if (!groups.budapest.length || !groups.regional.length) throw Error("Include both Budapest and regional businesses");
const cutoff = Date.parse(today) - input.max_age_days * 86400000;
function compare(s) {
  const rows = new Map();
  let excluded = 0, outside = 0, duplicates = 0;
  for (const row of s.rows) {
    if (skip.has(row.id)) excluded++;
    else if (!reference.has(row.id)) outside++;
    else if (rows.has(row.id)) {
      duplicates++;
      rows.set(row.id, null);
    } else rows.set(row.id,row);
  }
  function count(keys) {
    const totals = {sample:keys.length, matched:0, ambiguous:0, wrong_city:0, unverified:0, stale:0, usable:0};
    for (const key of keys) {
      if (!rows.has(key)) continue;
      totals.matched++;
      const r = rows.get(key);
      if (!r) totals.ambiguous++;
      else if (r.city !== reference.get(key)) totals.wrong_city++;
      else if (!r.business_verified) totals.unverified++;
      else if (!r.verified_on || Date.parse(r.verified_on)<cutoff) totals.stale++;
      else totals.usable++;
    }
    return {...totals, coverage_pct: Math.round(10000*totals.matched/keys.length)/100,
      usable_pct: Math.round(10000*totals.usable/keys.length)/100};
  }
  const total = count([...reference.keys()]);
  return {source:s.name, excluded, outside, duplicates, total, budapest:count(groups.budapest),
    regional:count(groups.regional), sample_cost_usd_cents:s.sample_cost_usd_cents,
    usd_cents_per_usable:total.usable ? Math.round(s.sample_cost_usd_cents/total.usable) : null};
}
console.log(JSON.stringify({today, max_age_days:input.max_age_days, results:input.sources.map(compare)},null,2));
