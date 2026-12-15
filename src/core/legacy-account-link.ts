import { isCustomerSport } from "./customer-sports";
import { memberReturnPath } from "./member-access-recovery";

const campaignKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

// Preserve only navigation hints. The signup page still checks the invitation,
// recipient, campaign and reward eligibility. Never forward arbitrary parameters.
export function legacyAccountLink(section: string, query: URLSearchParams) {
  const dest = section === "join" ? "/app/signup" : section === "login" ? "/app/login" : null;
  if (!dest) return null;
  const out = new URLSearchParams();
  const single = (key: string) => {
    const values = query.getAll(key);
    return values.length === 1 ? values[0] : undefined;
  };
  if (section === "join") {
    if (query.has("invite")) {
      const invite = single("invite") ?? "";
      // An invalid invite must show the existing warning, never fall back to a different sponsor.
      out.set("invite", /^[a-f0-9]{64}$/.test(invite) ? invite : "invalid");
    } else {
      const ref = single("ref");
      if (ref && /^[a-z0-9_-]{1,64}$/i.test(ref)) out.set("ref", ref);
    }
    const sport = single("sport");
    if (isCustomerSport(sport)) out.set("sport", sport);
    if (query.has("campaign")) {
      const campaign = single("campaign") ?? "";
      out.set("campaign", /^[a-z0-9._-]{1,80}$/i.test(campaign) ? campaign : "invalid");
    }
  } else {
    const next = memberReturnPath(single("next"));
    if (next) out.set("next", next);
  }
  for (const key of campaignKeys) {
    const value = single(key);
    if (value && /^[a-z0-9 ._-]{1,80}$/i.test(value)) out.set(key, value);
  }
  return out.size ? dest + "?" + out : dest;
}
