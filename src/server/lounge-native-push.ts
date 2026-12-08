import "server-only";
import { sign } from "node:crypto";
import { connect } from "node:http2";
import type {
  NativeRegistration,
  ReplyTarget,
} from "@/core/lounge-native-push";
import { googlePlayOAuth } from "./google-play-oauth";
import { loungePushCopy } from "@/core/lounge-native-push";

const project = "docked-locker-room-au";
const sender = "docked-lounge-sender@" + project + ".iam.gserviceaccount.com";
const topic = "au.com.docked.app";
type Outcome = "retry" | "expired" | "sent";

export function nativeSenderReady(provider: NativeRegistration["provider"]) {
  if (provider === "fcm") return Boolean(process.env.LOUNGE_FCM_PRIVATE_KEY);
  return Boolean(
    process.env.LOUNGE_APNS_KEY_ID && process.env.LOUNGE_APNS_PRIVATE_KEY,
  );
}
let googleToken: (() => Promise<string>) | undefined;
async function sendAndroid(
  token: string,
  target: ReplyTarget,
  category: string,
): Promise<Outcome> {
  const { title, body, kind } = loungePushCopy(category);
  googleToken ??= googlePlayOAuth(
    sender,
    process.env.LOUNGE_FCM_PRIVATE_KEY!.replaceAll("\\n", "\n"),
    "firebase.messaging",
  );
  const response = await fetch(
    "https://fcm.googleapis.com/v1/projects/" + project + "/messages:send",
    {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + (await googleToken()),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title, body },
          data: { kind, ...target },
          android: { ttl: "300s", notification: { tag: target.message } },
        },
      }),
    },
  );
  if (response.ok) return "sent";
  const error = await response.json().catch(() => null);
  const unregistered = error?.error?.details?.some(
    (detail: { errorCode?: string }) => detail.errorCode === "UNREGISTERED",
  );
  return unregistered ? "expired" : "retry";
}

let appleToken: { value: string; issued: number } | undefined;
function appleAuthorization() {
  const now = Math.floor(Date.now() / 1000);
  if (appleToken && now - appleToken.issued < 45 * 60) return appleToken.value;
  const encode = (data: object) =>
    Buffer.from(JSON.stringify(data)).toString("base64url");
  const header = encode({ alg: "ES256", kid: process.env.LOUNGE_APNS_KEY_ID });
  const claims = encode({ iss: "WRXY49WL47", iat: now });
  const jwt = header + "." + claims;
  const signature = sign("sha256", Buffer.from(jwt), {
    key: process.env.LOUNGE_APNS_PRIVATE_KEY!.replaceAll("\\n", "\n"),
    dsaEncoding: "ieee-p1363",
  });
  appleToken = {
    value: jwt + "." + signature.toString("base64url"),
    issued: now,
  };
  return appleToken.value;
}
function sendApple(device: string, target: ReplyTarget, category: string): Promise<Outcome> {
  const { title, body, kind } = loungePushCopy(category);
  const authorization = appleAuthorization();
  return new Promise((resolve) => {
    const session = connect("https://api.push.apple.com");
    const finish = (result: Outcome) => {
      clearTimeout(timer);
      session.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish("retry"), 8000);
    session.once("error", () => finish("retry"));
    const req = session.request({
      ":method": "POST",
      ":path": "/3/device/" + device,
      authorization: "bearer " + authorization,
      "apns-topic": topic,
      "apns-push-type": "alert",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 300),
      "apns-collapse-id": target.message,
    });
    let status = 0,
      answer = "";
    req.on("response", (headers) => {
      status = Number(headers[":status"]);
    });
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      if (answer.length < 4096) answer += chunk;
    });
    req.on("error", () => finish("retry"));
    req.on("end", () => {
      let reason = "";
      try {
        reason = JSON.parse(answer).reason;
      } catch {}
      finish(
        status === 200
          ? "sent"
          : status === 410 || reason === "BadDeviceToken"
            ? "expired"
            : "retry",
      );
    });
    req.end(
      JSON.stringify({
        aps: {
          alert: { title, body },
          sound: "default",
          "thread-id": (category === "market-offer" || category === "market-chat") ? "marketplace" : "locker-room",
        },
        kind,
        ...target,
      }),
    );
  });
}
export async function sendNativeLoungeAlert(
  device: NativeRegistration,
  target: ReplyTarget,
  category: string,
): Promise<Outcome> {
  if (!nativeSenderReady(device.provider)) return "retry";
  return device.provider === "apns"
    ? sendApple(device.token, target, category)
    : sendAndroid(device.token, target, category);
}
