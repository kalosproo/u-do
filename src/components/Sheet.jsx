import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiX } from "react-icons/fi";

/**
 * The sheet that capture, the command palette, shortcuts and the assistant
 * open on. A native modal dialog, so Escape, the focus trap and sitting above
 * everything come from the browser. `line` is the first row, beside Close.
 * `stay` keeps it open on a click outside, for sheets holding unsaved work.
 */
export default function Sheet({ label, line, onClose, stay = false, className = "", children }) {
  const ref = useRef(null);
  const [cameFrom] = useState(() => document.activeElement);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector("input, textarea")?.focus();
  }, []);

  useEffect(() => () => cameFrom?.focus?.(), [cameFrom]);

  return createPortal(
    <dialog
      ref={ref}
      className={`sheet ${className}`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (!stay && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet-body">
        <div className="sheet-line">
          {line}
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <FiX />
          </button>
        </div>
        {children}
      </div>
    </dialog>,
    document.body
  );
}
