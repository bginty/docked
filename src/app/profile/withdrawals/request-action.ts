"use server";
import { redirect } from "next/navigation";
import { submitPayout } from "@/server/withdrawal-reviews";

export async function requestWithdrawal(form: FormData) {
  let result = "received";
  let request: string | undefined;
  try {
    request = await submitPayout(form);
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error ? error.code : "";
    result =
      code === "22003"
        ? "balance"
        : code === "42501"
          ? "verification"
          : "check";
  }
  const query = new URLSearchParams({ result });
  if (request) query.set("request", request);
  redirect("/profile/withdrawals?" + query);
}
