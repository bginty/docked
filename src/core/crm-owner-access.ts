// Narrow rollout access only after the existing live owner and MFA checks.
export function crmOwnerAllowed(config: string | undefined, id: string) {
  const ids = (config ?? "").split(",").map(value => value.trim().toLowerCase());
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  return ids.length <= 2 && ids.every(value => uuid.test(value)) && ids.includes(id.toLowerCase());
}
