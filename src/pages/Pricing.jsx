import { IN_APP } from "../app/inApp";
import LegalPage from "../components/legal/LegalPage";
import PaymentTerms from "../components/legal/PaymentTerms";
import Plans from "../components/Plans";
import { isOnSale, useProPlan } from "../hooks/useProPlan";
import { TERMS_UPDATED, TERMS_VERSION } from "../utils/consent";
import { formatMoney } from "../utils/money";

const EMAIL = "muttukururahul@gmail.com";

/**
 * What U.Do costs, buying Pro, how to cancel, how refunds work and who to complain to.
 *
 * Indian e-commerce rules want all of this easy to find before anyone pays, so
 * it is readable signed out. Who sells it is typed in by an owner on the admin
 * console's Plans screen, and Pro can't go on sale without it.
 */
function Pricing() {
  const pro = useProPlan();
  const seller = pro?.seller || {};
  const email = seller.email || EMAIL;

  // Google Play wants its own billing for anything bought inside an app, so the app never sells Pro.
  const lead = !IN_APP && isOnSale(pro) ? <Plans pro={pro} /> : null;

  return (
    <LegalPage title="Pricing, refunds and contact" version={TERMS_VERSION} updated={TERMS_UPDATED} lead={lead}>
      <h2>What it costs</h2>
      <ul>
        <li><strong>Free</strong> costs nothing and needs no card. It shows ads.</li>
        <li>
          <strong>Pro</strong>{" "}
          {pro === undefined
            ? "…"
            : isOnSale(pro)
              ? `is ${formatMoney(pro.priceMinor, pro.currency || "INR")} a month. That is the full price, with any tax included. It has no ads, and no monthly limit on the assistant.`
              : "isn't on sale at the moment."}
        </li>
      </ul>

      <h2>How paying works</h2>
      <PaymentTerms />

      <h2>Contact</h2>
      <p>
        U.Do is run by {seller.legalName || "Rahul Muttukuru"}. Email{" "}
        <a href={`mailto:${email}`}>{email}</a>
        {seller.phone ? <>, or call <a href={`tel:${seller.phone.replace(/[^+\d]/g, "")}`}>{seller.phone}</a></> : null}.
      </p>
      {seller.address ? <p>{seller.address}</p> : null}
      {seller.gstin ? <p>GSTIN: {seller.gstin}</p> : null}

      <h2>Complaints</h2>
      <p>
        Write to {seller.grievanceOfficer ? `${seller.grievanceOfficer}, our grievance officer,` : "Rahul Muttukuru"} at
        the address above. We answer within 48 hours to say we have it, send you a copy of
        your complaint, and settle it within one month.
      </p>
      <p>
        If you&apos;re not happy with the answer, you can go to the National Consumer Helpline
        on 1915 or at{" "}
        <a href="https://consumerhelpline.gov.in" target="_blank" rel="noreferrer noopener">consumerhelpline.gov.in</a>.
      </p>
      {seller.auditedOn ? (
        <p>
          We last checked U.Do against India&apos;s Guidelines for Prevention and Regulation of
          Dark Patterns, 2023 on{" "}
          {new Date(`${seller.auditedOn}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}{" "}
          and found none.
        </p>
      ) : null}
    </LegalPage>
  );
}

export default Pricing;
