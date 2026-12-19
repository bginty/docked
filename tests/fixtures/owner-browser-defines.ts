// The isolated browser bundle does not run through Next's public environment transform.
export const ownerBrowserDefines = {
  "process.env.NODE_ENV": '"production"',
  "process.env.NEXT_PUBLIC_CUSTOMER_BRAND": JSON.stringify(
    process.env.NEXT_PUBLIC_CUSTOMER_BRAND ?? "",
  ),
  "process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW": JSON.stringify(
    process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW ?? "false",
  ),
  "process.env.NEXT_PUBLIC_DYNASTY_SUPPORT": JSON.stringify(
    process.env.NEXT_PUBLIC_DYNASTY_SUPPORT ?? "false",
  ),
};
