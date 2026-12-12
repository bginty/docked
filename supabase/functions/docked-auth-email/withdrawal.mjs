import { projectUrl, productionRecipientAllowed } from "./mail.mjs";
import { withdrawalNoticeJob } from "./queue.mjs";

export async function enqueueWithdrawalNotice(
  env,
  rpc,
  fetcher = fetch,
  payout = false,
) {
  if (
    env.SUPABASE_URL !== projectUrl ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    !productionRecipientAllowed("support@docked.com.au", env)
  )
    return "off";
  const ticket = async (id, job) => {
    const response = await fetcher(
      projectUrl +
        "/rest/v1/rpc/" +
        (payout ? "docked_payout_mail" : "docked_withdrawal_mail"),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          [payout ? "p_request" : "p_case"]: id,
          p_job: job,
        }),
      },
    );
    if (!response.ok) throw Error("Case notice unavailable");
    return response.json();
  };
  const notice = await ticket(null, null);
  if (!notice) return "idle";
  const id = payout ? notice.id : notice;
  const job = await withdrawalNoticeJob(
    payout ? notice.caseId : id,
    env.SEND_EMAIL_HOOK_SECRET,
    payout ? notice : undefined,
  );
  await rpc("enqueue", { mode: "production", jobs: [job] });
  if ((await ticket(id, job.id)) !== (payout ? true : id))
    throw Error("Could not confirm case notice");
  return "queued";
}
