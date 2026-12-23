import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createDb } from "./harness";

// pg_cron keeps every run forever, so the setup file has to clear old ones; this runs the command exactly as it is written there.
test("the job log cleanup keeps the last three days", async () => {
  const command = /'demail-job-log', '[^']+', \$job\$([\s\S]+?)\$job\$/.exec(readFileSync("supabase/setup/schedule.sql", "utf8"))?.[1];
  expect(command).toBeTruthy();
  const db = await createDb();
  await db.exec(`create table cron.job_run_details (runid bigint primary key, start_time timestamptz);
    insert into cron.job_run_details values (1, now() - interval '30 days'), (2, now() - interval '73 hours'), (3, now() - interval '71 hours'), (4, now())`);
  await db.exec(command!);
  expect((await db.query("select runid::int as id from cron.job_run_details order by 1")).rows).toEqual([{ id: 3 }, { id: 4 }]);
  await db.close();
});
