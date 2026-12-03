"use server";
import { redirect } from "next/navigation";
import { withdrawalReviews } from "@/server/withdrawal-reviews";

export async function decideCase(form: FormData) {
  let result = "saved";
  try {
    await withdrawalReviews({
      caseId: String(form.get("caseId") ?? ""),
      outcome: String(form.get("outcome") ?? ""),
    });
  } catch {
    result = "retry";
  }
  redirect("/staff/withdrawal-reviews?result=" + result);
}
