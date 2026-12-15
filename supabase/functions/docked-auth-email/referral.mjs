import { projectUrl, productionRecipientAllowed, sendGraph } from "./mail.mjs";

export async function deliverReferralNotice(env, fetcher = fetch, send = sendGraph) {
  if (env.DOCKED_GRAPH_REFERRAL_NOTICES !== "true") return "off";
  if (env.SUPABASE_URL !== projectUrl || !env.SUPABASE_SERVICE_ROLE_KEY ||
      env.DOCKED_GRAPH_MAIL_ENABLED !== "true" || env.DOCKED_GRAPH_WORKER_READY !== "true")
    throw Error("Referral notice configuration unavailable");
  const claim = crypto.randomUUID();
  async function rpc(action) {
    const response = await fetcher(projectUrl + "/rest/v1/rpc/docked_round_one_mail", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({p_action:action, p_claim:claim}),
    });
    if (!response.ok) throw Error("Referral notice queue unavailable");
    return response.json();
  }
  const award = await rpc("claim");
  if (!award) return "idle";
  // The SQL claim is a durable dispatch fence. Never repeat a send whose
  // response may have been lost. Held and stale claims are reconciled by support.
  try {
    if (!["afl","nfl","nrl"].includes(award.sport) || !["1","3","9"].includes(award.qty) ||
        !productionRecipientAllowed(award.email, env)) throw Error("Invalid reward notice");
    const label = award.qty + "-card " + award.sport.toUpperCase() + " Standard pack";
    await send([{ subject: "Your Dynasty Deck referral pack is ready", body: {
      contentType:"Text", content: "You won a free " + label + " in Dynasty Deck’s Round 1 referral promotion. Your unopened pack is in My Packs. You can open it whenever you like.\n\nhttps://docked.com.au/fantasy/cards?tab=packs&sport=" + award.sport + "&packs=mine\n\nFor help, contact support@dynastydeck.com."
    }, replyTo: [{ emailAddress: { address: "support@dynastydeck.com" } }],
      toRecipients:[{emailAddress:{address:award.email}}] }], env, fetcher);
  } catch {
    await rpc("review");
    throw Error("Referral notice needs review");
  }
  await rpc("accepted");
  return "accepted";
}
