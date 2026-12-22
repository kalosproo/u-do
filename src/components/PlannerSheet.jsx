import { useEffect } from "react";
import { FiX } from "react-icons/fi";

/** The frame the planner's dialogs share: a title, a close button, Escape. */
function PlannerSheet({ title, onClose, children }) {
  useEffect(() => {
    const onKeyDown = (event) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="autoplan-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <section className="autoplan-popup">
        <div className="autoplan-header">
          <h2>{title}</h2>
          <button type="button" autoFocus className="btn btn-icon" onClick={onClose} aria-label="Close">
            <FiX aria-hidden="true" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export default PlannerSheet;
