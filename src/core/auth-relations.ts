/** Fixed SQL identifiers only. Preview's existing schema is deliberately unchanged. */
export function authUsersRelation(
  env: Record<string, string | undefined> = process.env,
) {
  return env.APP_ENV === "production" ||
    (env.NODE_ENV === "development" && env.DOCKED_RESTRICTED_AUTH_VIEWS === "true") ||
    env.DOCKED_BETA_STAGING === "true" ||
    env.DOCKED_ISOLATED_PUBLIC === "true"
    ? "private.runtime_auth_users"
    : "auth.users";
}
export function authSessionsRelation(
  env: Record<string, string | undefined> = process.env,
) {
  return env.APP_ENV === "production" ||
    (env.NODE_ENV === "development" && env.DOCKED_RESTRICTED_AUTH_VIEWS === "true") ||
    env.DOCKED_BETA_STAGING === "true" ||
    env.DOCKED_ISOLATED_PUBLIC === "true"
    ? "private.runtime_auth_sessions"
    : "auth.sessions";
}
