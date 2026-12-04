"use server";
import { redirect } from "next/navigation";
import { withdrawDocumentSubmission } from "@/server/withdrawal-reviews";
export async function withdrawSubmission(form: FormData) {
  let success = false;
  if (form.get("confirm") === "yes") {
    try {
      await withdrawDocumentSubmission(String(form.get("caseId")));
      success = true;
    } catch {}
  }
  redirect("/profile/identity-verification" + (success ? "" : "?result=retry"));
}
