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

export async function countsOpensFor(userId: string) {
  const [row] = await db().unsafe(openConsentQuery, [userId]);
  return row?.granted === true;
}

export async function setOpenPreference(userId: string, enabled: boolean) {
  await db().unsafe(setOpenConsentQuery, [
    userId,
    enabled,
    currentConsentVersions().privacy,
  ]);
}

export async function recordNativeOpen(userId: string, openId: string) {
  await db().unsafe(recordOpenQuery, [userId, openId]);
}

export async function countNativeOpens(firstDay: string, lastDay: string) {
  const [row] = await db().unsafe(countOpensQuery, [firstDay, lastDay]);
  return Number(row.total);
}
