import { createHash, timingSafeEqual } from "node:crypto";
import {
  type ScoreCache,
  type ScoreTarget,
} from "./gridiron-score-source";
import { readConfiguredRoundScores } from "./gridiron-live-source";

type Started = {
  state: "started";
  week: number;
  run: string;
  previous: ScoreCache;
  targets: ScoreTarget[];
};
type Job = Started | { state: "idle" | "cooldown" | "no-targets" | "no-round" };
type Batch = Awaited<ReturnType<typeof readConfiguredRoundScores>>;
export type RoundJobs = {
  claim(): Promise<Job>;
  finish(run: string, data: Batch | null): Promise<{ state: string }>;
};

export function validScoreCron(req: Request, secret?: string) {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return Boolean(
    secret &&
    secret.length >= 16 &&
    req.method === "GET" &&
    !new URL(req.url).search &&
    !req.headers.has("origin") &&
    !req.headers.has("x-forwarded-authorization") &&
    timingSafeEqual(
      hash(req.headers.get("authorization") ?? ""),
      hash("Bearer " + secret),
    ),
  );
}

// Claim and finish are separate short transactions. Never hold a week lock
// or require a signed-in member while waiting on the two provider files.
export async function runScheduledScores(jobs: RoundJobs, fetcher = fetch) {
  const job = await jobs.claim();
  if (job.state !== "started") return { state: job.state };
  try {
    const data = await readConfiguredRoundScores(
      job.week,
      job.targets,
      job.previous,
      fetcher,
    );
    const { state } = await jobs.finish(job.run, data);
    if (state !== "saved") throw Error("Postgame check not saved");
    return { state, week: job.week, awaitingStats: data.receipt.awaitingStats };
  } catch (err) {
    // A write may have committed even if the response was lost. The database
    // only marks outstanding runs failed. Abandoned claims expire on their own.
    await jobs.finish(job.run, null).catch(() => undefined);
    throw err;
  }
}
