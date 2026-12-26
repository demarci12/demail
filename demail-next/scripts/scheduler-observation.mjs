const jobs = ["send", "sync", "warmup"];

function sampleTime(workers) {
  if (!Array.isArray(workers) || workers.length !== jobs.length ||
      !jobs.every(job => workers.some(row => row?.job === job))) {
    throw Error("Expected one sample each for send, sync and warmup");
  }
  // The SQL query uses the same transaction timestamp for all three rows.
  const time = Date.parse(workers[0].observed_at);
  if (!Number.isFinite(time) || workers.some(row => Date.parse(row.observed_at) !== time)) {
    throw Error("Inconsistent scheduler observation timestamps");
  }
  return time;
}

function counter(value) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function compareWorkers(prior, { project, candidate, workers }) {
  if (prior?.project !== project || prior.candidate !== candidate) {
    throw Error("Use a baseline from this project and candidate commit");
  }
  const start = sampleTime(prior.workers);
  const end = sampleTime(workers);
  const seconds = (end - start) / 1000;
  if (seconds < 120 || seconds > 600) throw Error("Take both observations two to ten minutes apart");
  const advances = workers.map(row => {
    const before = prior.workers.find(r => r.job === row.job);
    const a = counter(before.runs);
    const b = counter(row.runs);
    const runs = a === null || b === null ? null : b - a;
    const latest = Date.parse(row.last_run_at);
    const advanced = row.healthy === true && before.healthy === true &&
      runs !== null && runs > 0 && latest > start && latest <= end;
    return { job: row.job, runs, advanced };
  });
  const held = prior.held === true && [...workers, ...prior.workers].every(row => row.held === true);
  return { seconds, advances, held_at_both_samples: held };
}
