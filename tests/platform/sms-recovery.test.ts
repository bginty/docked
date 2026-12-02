import { test } from "node:test";
import assert from "node:assert/strict";
import type { User } from "@supabase/supabase-js";
import { issueChallenge, matchesChallenge, verifiedRecoveryUser } from "../../src/core/sms-recovery";

test("text recovery binds the member, email and confirmed phone for five minutes", () => {
  const key = "fixture-secret", id = "fixture-member", email = "coach@example.test", phone = "+61400000000";
  const now = Date.UTC(2026, 11, 2);
  const challenge = issueChallenge(key, id, email, phone, now);
  assert(matchesChallenge(challenge, key, id, email, phone, now));
  assert(!matchesChallenge(challenge, key, id, email, phone, now + 300000));
  assert(!matchesChallenge(challenge, key, "another", email, phone, now));
  assert(!matchesChallenge(challenge, key, id, "other@example.test", phone, now));
  assert(!matchesChallenge(challenge, key, id, email, "+61400000001", now));
  assert(!matchesChallenge(challenge, "other key", id, email, phone, now));
  const user = { id, email, phone: phone.slice(1), email_confirmed_at: new Date(now).toISOString(),
    phone_confirmed_at: "2020-01-01T00:00:00Z", app_metadata: {} } as User;
  assert(verifiedRecoveryUser(user, id, email, phone));
  assert(!verifiedRecoveryUser({ ...user, phone_confirmed_at: undefined }, id, email, phone));
  assert(!verifiedRecoveryUser({ ...user, app_metadata: {email_ownership_verified: false} }, id, email, phone));
  assert(!verifiedRecoveryUser({ ...user, is_anonymous: true }, id, email, phone));
});
