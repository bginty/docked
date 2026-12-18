import { productName } from "./customer-brand";

// Keep member copy and the original records intact. Only format known system text.
export function loungeBody(body: string, announcement: boolean) {
  if (announcement && (
    body === "Legendary pull! A Docked member revealed a Legendary card." ||
    body === "Icon pull! A Docked member revealed a 1-of-1 Icon."
  )) return body.replace("A Docked member", `A ${productName} member`);
  return body;
}

export function communityNotice(title: string, group: string) {
  return group === "Company announcements" && title === "New company announcement from Docked"
    ? `New company announcement from ${productName}`
    : title;
}
