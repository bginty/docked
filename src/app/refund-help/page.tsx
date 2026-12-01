export const metadata = { title: "Email Docked about a refund" };

export default function RefundHelp() {
  return (
    <main className="page narrow release-policy">
      <h1>Refund help</h1>
      <p>Email Docked with the store you used, the credit amount and the approximate purchase date. Support will help you check the purchase and explain the refund process.</p>
      <div className="actions">
        <a className="button" href="mailto:support@docked.com.au?subject=Docked%20credit%20refund%20request">Compose email to support</a>
      </div>
      <p>If your mail app doesn’t open, send your request to <strong>support@docked.com.au</strong>.</p>
    </main>
  );
}
