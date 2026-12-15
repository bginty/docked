import { projectUrl, productionRecipientAllowed, sendGraph } from "./mail.mjs";
import { emailActionStyle } from "./presentation.mjs";

export function invitationMessage(job) {
  if (
    !/^[a-f0-9]{64}$/.test(job.token) ||
    !/^[a-f0-9]{64}$/.test(job.stop) ||
    !/^[A-Z0-9_]+-[0-9]{4}(?:-[0-9]+)?$/.test(job.code) ||
    !["afl", "nrl", "nfl"].includes(job.sport)
  )
    throw Error("Invalid invitation");
  const join = "https://docked.com.au/app/signup?invite=" + job.token;
  const stop = "https://docked.com.au/referrals/unsubscribe?token=" + job.stop;
  return {
    subject: "Your friend invited you to DYNASTY DECK",
    body: {
      contentType: "HTML",
      content:
        '<div style="font:16px/1.5 Arial,sans-serif;max-width:520px;margin:auto;color:#102840">' +
        '<div style="padding:20px;background:#081c35;color:white;font-size:24px"><strong>DYNASTY DECK</strong></div>' +
        (job.customerOnly
          ? "<h1>A pack for you.</h1><p>A DYNASTY DECK owner invited you. Sign up with this email and verify your Australian mobile. If you qualify, you receive one Standard 9-card pack.</p>"
          : "<h1>Give a pack. Get a pack.</h1><p>Your friend asked DYNASTY DECK to send you this invitation. Sign up with this email and verify your Australian mobile. If you both qualify, you each receive a Standard 9-card pack.</p>") +
        '<p><a style="' + emailActionStyle + '" href="' +
        join +
        '">Join DYNASTY DECK</a></p>' +
        "<p>Or enter <strong>" +
        job.code +
        "</strong> at signup. Your friend’s chosen sport is " +
        { afl: "Aussie Rules", nrl: "Rugby League", nfl: "American Football" }[
          job.sport
        ] +
        ". You can choose your sport at signup.</p>" +
        '<p><a href="https://docked.com.au/rewards">Eligibility</a> · <a href="' +
        stop +
        '">Unsubscribe from referral invitations</a></p>' +
        '<p>DYNASTY DECK · Dynasty Deck Pty Ltd · ABN 74 705 005 830<br><a href="mailto:support@dynastydeck.com">support@dynastydeck.com</a></p></div>',
    },
    replyTo: [{ emailAddress: { address: "support@dynastydeck.com" } }],
      toRecipients: [{ emailAddress: { address: job.email } }],
  };
}

export async function deliverFriendInvitation(
  env,
  fetcher = fetch,
  send = sendGraph,
) {
  if (
    env.DOCKED_GRAPH_REFERRAL_NOTICES !== "true" ||
    env.SUPABASE_URL !== projectUrl ||
    env.DOCKED_GRAPH_WORKER_READY !== "true" ||
    env.DOCKED_GRAPH_MAIL_ENABLED !== "true" ||
    !env.SUPABASE_SERVICE_ROLE_KEY
  )
    return "off";
  const lease = crypto.randomUUID();
  async function rpc(action) {
    const res = await fetcher(
      projectUrl + "/rest/v1/rpc/docked_friend_invitation_mail",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_action: action, p_claim: lease }),
      },
    );
    if (!res.ok) throw Error("Invitation queue unavailable");
    return res.json();
  }
  const job = await rpc("claim");
  if (!job) return "idle";
  try {
    if (!productionRecipientAllowed(job.email, env))
      throw Error("Recipient unavailable");
    await send([invitationMessage(job)], env, fetcher);
  } catch {
    await rpc("review");
    throw Error("Invitation delivery requires review");
  }
  await rpc("accepted");
  return "accepted";
}
