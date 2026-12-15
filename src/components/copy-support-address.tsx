"use client";
import { supportAddress } from "../brand/customer-brand";
import { useState } from "react";

export function CopySupportAddress() {
  const [status, setStatus] = useState("");
  return (
    <>
      <button className="pack-control primary" type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(supportAddress);
          setStatus("Email address copied.");
        } catch {
          setStatus("Select and copy the email address above.");
        }
      }}>Copy email address</button>
      <span role="status"> {status}</span>
    </>
  );
}
