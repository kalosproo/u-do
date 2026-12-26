import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowLeft } from "react-icons/fi";

import "../../styles/legal.css";

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** A legal document as a page: the text at a readable measure, its headings beside it. */
function LegalPage({ title, version, updated, lead, children }) {
  const [sections, setSections] = useState([]);

  // Read from the text itself, so the list can never drift from the document.
  const readSections = useCallback((body) => {
    if (!body) return;
    const headings = [...body.querySelectorAll("h2")];
    headings.forEach((heading) => {
      heading.id = slug(heading.textContent);
    });
    setSections(headings.map(({ id, textContent }) => [id, textContent]));
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-sub">
            Version {version} · Last updated {updated}
          </p>
        </div>
      </header>

      {lead}

      <div className="legal">
        <div className="panel">
          <div ref={readSections} className="legal-body">
            {children}
          </div>
          <Link to="/" className="btn legal-foot">
            <FiArrowLeft aria-hidden="true" /> Back to U.Do
          </Link>
        </div>

        <nav className="legal-contents" aria-labelledby="legal-contents-title">
          <h2 id="legal-contents-title">On this page</h2>
          {sections.map(([id, text]) => (
            <a key={id} href={`#${id}`}>
              {text}
            </a>
          ))}
        </nav>
      </div>
    </section>
  );
}

export default LegalPage;
