"use server";
import { redirect } from "next/navigation";
import {
  withdrawalReviews,
  recordChecks,
  changeHold,
  decidePayout,
  linkTransfer,
  reconcilePayout,
} from "@/server/withdrawal-reviews";
import { z } from "zod";

export async function decideCase(form: FormData) {
  let result = "saved";
  try {
    if (form.has("idKind")) await recordChecks(form);
    else
      await withdrawalReviews({
        caseId: String(form.get("caseId") ?? ""),
        outcome: String(form.get("outcome") ?? ""),
      });
  } catch {
    result = "retry";
  }
  returnToCase(form, result);
}

function returnToCase(form: FormData, result: string, field: "caseId" | "request" = "caseId"): never {
  const id = z.string().uuid().safeParse(form.get(field));
  redirect(
    "/staff/withdrawal-reviews?result=" +
      result +
      (id.success ? "&case=" + id.data : ""),
  );
}
export async function updateHold(form: FormData) {
  let result = "hold";
  try {
    if (form.get("confirm") !== "yes") throw Error();
    await changeHold(String(form.get("caseId")), String(form.get("reason")));
  } catch {
    result = "retry";
  }
  returnToCase(form, result);
}
export async function attachTransfer(form: FormData) {
  let result = "linked";
  try {
    await linkTransfer(
      String(form.get("caseId")),
      String(form.get("request")),
      String(form.get("transfer")),
    );
  } catch {
    result = "retry";
  }
  returnToCase(form, result);
}

export async function reviewPayout(form: FormData) {
  let result = "payout";
  try {
    await decidePayout(form);
  } catch {
    result = "payout-retry";
  }
  returnToCase(form, result, "request");
}

export async function recordSettlement(form: FormData) {
  let result = "funded";
  try {
    await reconcilePayout(form);
  } catch {
    result = "unmatched";
  }
  returnToCase(form, result);
}
