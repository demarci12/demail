import { expect, test } from "vitest";
import { scorecardQueries } from "../../scripts/scorecard-queries.mjs";
import { createDb, createOrg } from "./harness";

test("the operator scorecard counts settled cash and renewals inside the UTC window", async () => {
  const db = await createDb();
  try {
    const { orgId } = await createOrg(db);
    const second = await createOrg(db);
    await db.query(`insert into public.outreach_orders
      (organization_id,status,created_at,paid_at,days) values
      ($1,'closed','2024-12-01Z','2024-12-03Z',30),
      ($1,'closed','2025-01-02Z','2025-01-02Z',30),
      ($1,'paid','2025-02-01Z','2025-02-01Z',30),
      ($2,'closed','2024-12-01Z','2024-12-10Z',30)`, [orgId, second.orgId]);
    const query = scorecardQueries("2025-01-01", "2025-02-01");
    const rows = (await db.query(query.customers)).rows;
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual(expect.objectContaining({ organization_id: orgId, cohort_size: 2, cash: 99, eligible: 1, renewed: 1 }));
    expect(rows).toContainEqual(expect.objectContaining({ organization_id: second.orgId, cohort_size: 2, cash: null, eligible: 1, renewed: 0 }));
    expect((await db.query(query.feedback)).rows).toMatchObject([{ responses: 0, interested: 0 }]);
    await db.query(`insert into public.pilot_feedback (organization_id,order_id,answer,created_at)
      select organization_id,id,v.answer,v.at::timestamptz from public.outreach_orders
      cross join (values ('price','2025-01-03Z'),('continue','2025-01-04Z'),('other','2025-02-01Z')) v(answer,at)
      where organization_id=$1 and paid_at='2025-01-02Z'`, [orgId]);
    expect((await db.query(query.feedback)).rows).toMatchObject([{ responses: 1, interested: 1, price: 0, other: 0 }]);
  } finally {
    await db.close();
  }
});

test("scorecard SQL rejects malformed dates and invalid windows", () => {
  expect(() => scorecardQueries("2025-02-29", "2025-03-01")).toThrow();
  expect(() => scorecardQueries("2025-01-01", "2025-01-01")).toThrow();
  expect(() => scorecardQueries("2025-01-01", "2027-01-01")).toThrow();
});
