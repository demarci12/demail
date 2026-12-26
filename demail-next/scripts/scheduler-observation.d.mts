type Worker = {
  job: string;
  held: boolean | null;
  healthy: boolean;
  runs: number | string | null;
  observed_at: string;
  last_run_at: string | null;
};

type Sample = { project: string; candidate: string; workers: Worker[] };

export function compareWorkers(prior: Sample & { held: boolean | null }, current: Sample): {
  seconds: number;
  advances: { job: string; runs: number | null; advanced: boolean }[];
  held_at_both_samples: boolean;
};
