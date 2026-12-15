import { productName, supportAddress, supportMailto } from "@/brand/customer-brand";
export const metadata = { title: `Email ${productName} about a refund` };

export default function RefundHelp() {
  return (
    <div className="page narrow release-policy">
      <h1>Refund help</h1>
      <p>Email {productName} with the store you used, the credit amount and the approximate purchase date. Support will help you check the purchase and explain the refund process.</p>
      <div className="actions">
        <a className="button" href={`${supportMailto}?subject=${encodeURIComponent(productName)}%20credit%20refund%20request`}>Compose email to support</a>
      </div>
      <p>If your mail app doesn’t open, send your request to <strong>{supportAddress}</strong>.</p>
    </div>
  );
}
