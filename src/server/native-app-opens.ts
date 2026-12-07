import "server-only";
import { db } from "./db";
import { nativeOpenStart } from "@/core/native-app-opens";
import { currentConsentVersions } from "@/core/auth-readiness";
import {
  openConsentQuery,
  setOpenConsentQuery,
  recordOpenQuery,
  countOpensQuery,
} from "./native-app-open-queries";

export function appOpenTrackingStart() {
  return nativeOpenStart(process.env.DOCKED_APP_OPENS_FROM);
}

export async function openPreference(userId: string): Promise<boolean | null> {
  const [row] = await db().unsafe(openConsentQuery, [userId]);
  return row?.granted ?? null;
}

export async function setOpenPreference(
  userId: string,
  enabled: boolean,
  initial?: { openId?: string },
) {
  const version = currentConsentVersions().privacy;
  await db().begin(async (tx) => {
    // Serialize this member's prompt and settings decisions across devices.
    await tx`select pg_advisory_xact_lock(hashtextextended(${"native-open-preference:" + userId},0))`;
    if (initial && (await tx.unsafe(openConsentQuery, [userId])).length) return;
    await tx.unsafe(setOpenConsentQuery, [userId, enabled, version]);
    if (enabled && initial?.openId)
      await tx.unsafe(recordOpenQuery, [userId, initial.openId]);
  });
}

export async function recordNativeOpen(userId: string, openId: string) {
  await db().unsafe(recordOpenQuery, [userId, openId]);
}

export async function countNativeOpens(firstDay: string, lastDay: string) {
  const [row] = await db().unsafe(countOpensQuery, [firstDay, lastDay]);
  return Number(row.total);
}
