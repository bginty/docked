import { dynastyDeckBrand, dynastyDeckPreview } from "./customer-brand";

// A separate operator notice supplements terms already accepted by members.
// No previous operator, consent, sponsor, order or provider record is rewritten.
export const dynastyOperator = dynastyDeckBrand && !dynastyDeckPreview &&
  process.env.DYNASTY_OPERATOR_FROM === "2026-12-15";

export const companyName = "Dynasty Deck Pty Ltd";
export const operatorDetails = companyName + " · ABN 74 705 005 830 · ACN 705 005 830";
export const handoverDate = "15 December 2026";
