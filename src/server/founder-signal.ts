import { after } from "next/server";
import { db } from "@/server/db";

// No new calls from the browser. Opt-in is rechecked by the database at write time.
export function observeAction(
  req: Request,
  id: string,
  kind: "Team" | "Login",
  sport = "",
) {
  if (
    process.env.DOCKED_HOSTED_PRODUCTION !== "true" ||
    process.env.DOCKED_BETA_STAGING === "true" ||
    req.headers.get("DNT") === "1" ||
    req.headers.get("Sec-GPC") === "1"
  )
    return;
  try {
    after(async () => {
      try {
        await db()`select private.founder_signal(${id}::uuid,${kind},${sport})`;
      } catch {
        /* Optional signal only. */
      }
    });
  } catch {
    /* Response lifetime is unavailable. */
  }
}
