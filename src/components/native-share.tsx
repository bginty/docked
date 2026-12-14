"use client";
import { productName } from "../brand/customer-brand";
import { useState } from "react";
import { safeSharePath } from "@/core/native-navigation";
import { isDockedNative } from "./native-bridge";
export async function lightNativeFeedback(optIn?: boolean) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    if (!isDockedNative()) {
      if (optIn) navigator.vibrate?.(28);
      return;
    }
    if (!(optIn ?? localStorage.getItem("docked-native-haptics") === "true"))
      return;
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {}
}
export function NativeShare({
  path,
  title = `${productName} record`,
}: {
  path: string;
  title?: string;
}) {
  const [message, setMessage] = useState("");
  async function share() {
    const route = safeSharePath(path);
    if (!route) {
      setMessage("This private or unsupported address cannot be shared.");
      return;
    }
    try {
      if (isDockedNative()) {
        const { Share } = await import("@capacitor/share");
        if (!(await Share.canShare()).value) throw new Error("unavailable");
        await Share.share({
          title,
          text: `${productName} preview link. Access controls apply; estimates are not guaranteed profit.`,
          url: `docked://${route.slice(1)}`,
          dialogTitle: `Share ${productName} link`,
        });
        setMessage(
          `Share sheet closed. ${productName} has not posted anything automatically.`,
        );
        await lightNativeFeedback();
      } else {
        await navigator.clipboard.writeText(`${location.origin}${route}`);
        setMessage("Link copied. Access controls still apply.");
      }
    } catch {
      setMessage(
        "Sharing was cancelled or unavailable. No automatic message was sent.",
      );
    }
  }
  return (
    <div className="native-share">
      <button type="button" className="button ghost small" onClick={share}>
        Share link
      </button>
      <p role="status">{message}</p>
    </div>
  );
}
