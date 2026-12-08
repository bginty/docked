import { performance } from "node:perf_hooks";

type ReadStage = "session" | "onboarding" | "admission" | "wallet" | "conversation";
export type MeasureRead = <T>(stage: ReadStage, work: () => Promise<T>) => Promise<T>;

/** Browser diagnostics for this one request. Only fixed stage names and elapsed time leave the server. */
export async function withMemberReadTiming(work: (measure: MeasureRead) => Promise<Response>) {
  const timings: string[] = [];
  const response = await work(async (stage, read) => {
    const start = performance.now();
    try {
      return await read();
    } finally {
      timings.push(`${stage};dur=${(performance.now() - start).toFixed(1)}`);
    }
  });
  if (timings.length) response.headers.append("Server-Timing", timings.join(", "));
  return response;
}
