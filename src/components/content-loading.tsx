import { productName } from "../brand/customer-brand";
import { LightSweep } from "./startup-loading";
export function ContentLoading({
  label = `Getting ${productName} ready…`,
}: {
  label?: string;
}) {
  return (
    <LightSweep compact label={label} />
  );
}
