import postgres from "postgres";
import { appleReviewOrigin } from "../core/isolated-public-preview.mjs";
import {
  appleFullPreview,
  appleReviewWindow,
} from "../core/apple-review-window";
import { databaseConnectionOptions } from "./database-tls";
import { assertAppleReviewRole } from "./apple-review-access";

let pool: ReturnType<typeof postgres> | undefined;
export function reviewPool(database: string) {
  return (pool ??= postgres(database, {
    ...databaseConnectionOptions(database),
    max: 2,
    prepare: false,
    idle_timeout: 10,
  }));
}

export async function appleReviewTransportAllowed(
  origin: string,
  user: { id: string; email?: string },
) {
  const grant = appleReviewWindow(process.env);
  if (
    origin !== appleReviewOrigin ||
    !grant?.deployment ||
    grant.origin !== origin ||
    !appleFullPreview(process.env) ||
    grant.member !== user.id ||
    grant.email.toLowerCase() !== user.email?.toLowerCase()
  )
    return false;
  const sql = reviewPool(grant.database);
  await assertAppleReviewRole(sql);
  const [active] =
    await sql`select 1 from apple_review_sandbox.control where id and member_id=${grant.member}::uuid
    and purpose=${grant.purpose} and deployment_id=${grant.deployment} and opens_at<=clock_timestamp() and closes_at>clock_timestamp()`;
  return !!active;
}
