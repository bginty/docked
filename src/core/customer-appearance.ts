export const appearanceCookie = "docked_appearance";
export type CustomerAppearance = "light" | "dark";
export function customerAppearance(value?: string): CustomerAppearance {
  return value === "light" ? "light" : "dark";
}
