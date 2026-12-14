"use client";
import { productName } from "../brand/customer-brand";
import { useId, useState, type InputHTMLAttributes } from "react";
import { passwordHint } from "@/core/member-password";

export function MemberPasswordField({ label, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [help, setHelp] = useState(false);
  const choosing = input.autoComplete === "new-password" && input.name === "password";
  return (
    <div className="app-auth-field member-password">
      <div className="member-password-label">
        <label htmlFor={id}>{label}</label>
        {choosing && <button type="button" className="member-password-help" title={passwordHint}
          aria-label="Password requirements" aria-expanded={help} aria-controls={id + "-help"}
          onClick={() => setHelp(!help)}>ⓘ</button>}
      </div>
      <div className="member-password-input">
        <input {...input} id={id} type={visible ? "text" : "password"}
          autoCapitalize="none" spellCheck={false} aria-describedby={choosing ? id + "-hint" : undefined} />
        <button type="button" aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
          aria-controls={id} onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button>
      </div>
      {choosing && <small id={id + "-hint"}>{passwordHint}</small>}
      {choosing && <small id={id + "-help"} hidden={!help}>Choose a unique password. {productName} also checks for passwords known to be easy to guess or exposed in a data breach.</small>}
    </div>
  );
}
