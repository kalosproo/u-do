import LegalPage from "../components/legal/LegalPage";
import TermsContent from "../components/legal/TermsContent";
import { TERMS_UPDATED, TERMS_VERSION } from "../utils/consent";

/**
 * The Terms of Service, in plain words.
 *
 * Like the privacy policy, every statement about what the app does is
 * checkable in this repo: deletion, Pro cancellation, backups and sign-out
 * all describe code that exists. Readable signed out, because it is what
 * someone signing up agrees to.
 */
function Terms() {
  return (
    <LegalPage title="Terms of Service" version={TERMS_VERSION} updated={TERMS_UPDATED}>
      <TermsContent />
    </LegalPage>
  );
}

export default Terms;
