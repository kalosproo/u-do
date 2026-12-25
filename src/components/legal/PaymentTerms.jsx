/** What someone agrees to by paying: shown in the Terms and on the pricing page, word for word the same. */
function PaymentTerms() {
  return (
    <>
      <h3>Paying and renewing</h3>
      <ul>
        <li>Pro is a monthly subscription paid through Razorpay. The price you see is the full amount, with any tax included.</li>
        <li>You must be 18 or over to buy it. If you&apos;re younger, a parent or guardian has to buy it for you.</li>
        <li>It renews automatically every month until you cancel. Your bank or UPI app has to tell you at least 24 hours before each renewal, and you can stop it there too.</li>
        <li>If the price changes, only new subscriptions pay the new price. Yours stays at the price you agreed to.</li>
        <li>The Free plan shows ads and can limit how much you add. Pro has neither. Reaching a limit never deletes or locks what you already have.</li>
      </ul>

      <h3>Cancelling</h3>
      <p>
        Cancel any time in <strong>Profile → Plan</strong>, without asking us. You keep Pro
        until the end of the month you&apos;ve paid for, and you won&apos;t be charged again.
      </p>

      <h3>Refunds</h3>
      <ul>
        <li>You get a full refund if you were charged by mistake, charged twice, charged after cancelling, or paid and didn&apos;t get Pro. Email us and we&apos;ll put it right.</li>
        <li>We don&apos;t refund part of a month that has already started, except where the law requires it.</li>
        <li>Once a refund is agreed, we send it within 7 working days to the way you paid. Your bank then decides how long it takes to show.</li>
      </ul>
    </>
  );
}

export default PaymentTerms;
