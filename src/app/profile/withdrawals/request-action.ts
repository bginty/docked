"use server";
import { redirect } from "next/navigation";
import { cancelPayout, submitPayout } from "@/server/withdrawal-reviews";

export async function cancelWithdrawal(form: FormData) {
  let result = "cancelled";
  let request: string | undefined;
  try {
    request = await cancelPayout(form);
  } catch (error) {
    result =
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "55000"
        ? "decided"
        : "check";
  }
  const query = new URLSearchParams({ result });
  if (request) query.set("request", request);
  redirect("/profile/withdrawals?" + query);
}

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
