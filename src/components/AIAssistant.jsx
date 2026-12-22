import { useState } from "react";
import { FiAlertCircle, FiCheck, FiMessageCircle, FiX } from "react-icons/fi";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { ask, formatAssistantError } from "../services/ai/assistant";
import { applyCalls } from "../services/ai/runtime";
import { isDestructive, summarizeCall } from "../services/ai/tools";
import Sheet from "./Sheet";

const SUGGESTIONS = [
  "What should I focus on today?",
  "How much did I spend this month?",
  "Which habits am I behind on?",
];

/**
 * Thin shell around services/ai: it collects a question, shows what the
 * assistant read, and applies staged actions only when the user confirms.
 * None of the reasoning or data access lives here.
 */
function AIAssistant({ onOpen }) {
  const requireUser = useAuthGuard();

  const [isOpen, setIsOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState([]);
  const [outcome, setOutcome] = useState(null);

  const reset = () => {
    setReply("");
    setPending([]);
    setOutcome(null);
    setStatus("");
  };

  const close = () => {
    setIsOpen(false);
    setQuestion("");
    reset();
  };

  // The textarea grows with the text instead of hiding it on one line.
  const autoGrow = (element) => {
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  };

  const submit = async (text = question) => {
    const user = requireUser();
    if (!user || !text.trim() || busy) return;

    setBusy(true);
    reset();

    try {
      const result = await ask({ uid: user.uid, user }, text.trim());
      setReply(result.reply || "Done.");
      setPending(result.actions);
    } catch (error) {
      setStatus(formatAssistantError(error));
    } finally {
      setBusy(false);
    }
  };

  const confirmActions = async () => {
    const user = requireUser();
    if (!user || !pending.length) return;

    const destructive = pending.filter((call) => isDestructive(call.tool));

    if (destructive.length) {
      const lines = destructive.map((call) => `• ${summarizeCall(call)}`).join("\n");
      if (!window.confirm(`This permanently deletes data:\n\n${lines}\n\nContinue?`)) return;
    }

    setBusy(true);
    setStatus("");

    try {
      // Reported straight from what actually ran — never assumed.
      const result = await applyCalls({ uid: user.uid, user }, pending, { confirmedDestructive: true });
      setOutcome(result);
      setPending([]);
    } catch (error) {
      setStatus(error?.message || "Couldn't apply those changes.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="nav-item"
        onClick={() => {
          onOpen();
          setIsOpen(true);
        }}
        title="Assistant"
      >
        <FiMessageCircle />
        <span className="nav-label">Assistant</span>
      </button>

      {isOpen ? (
        <Sheet
          label="Assistant"
          onClose={close}
          stay
          className="is-wide"
          line={
            <textarea
              rows={1}
              aria-label="Ask the assistant"
              placeholder="Ask, or tell me what to change"
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                autoGrow(event.target);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
          }
        >
          <div className="sheet-foot">
            <p className="panel-note">
              I read your real tasks, habits, spending and friends. Any change is shown for you to
              confirm first.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => submit()} disabled={busy || !question.trim()}>
              {busy ? "Thinking…" : "Ask"}
            </button>
          </div>

          {!reply && !outcome && !busy ? (
            <div className="assistant-ideas">
              {SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="command-item"
                  onClick={() => {
                    setQuestion(item);
                    submit(item);
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          ) : null}

          {busy && !reply ? (
            <div className="assistant-reply" aria-hidden="true">
              <div className="skeleton skeleton-text" />
              <div className="skeleton skeleton-text" />
            </div>
          ) : null}

          {status ? <p className="sheet-error" role="alert">{status}</p> : null}

          {reply ? <p className="assistant-reply" role="status">{reply}</p> : null}

          {pending.length ? (
            <div className="assistant-changes">
              <p className="panel-note">
                {pending.length} change{pending.length === 1 ? "" : "s"} ready. Nothing is saved until you
                confirm.
              </p>

              <ul>
                {pending.map((call, index) => (
                  <li key={`${call.tool}-${index}`} className={isDestructive(call.tool) ? "is-destructive" : ""}>
                    <span>{summarizeCall(call)}</span>
                    <button
                      type="button"
                      className="btn btn-icon"
                      aria-label={`Drop: ${summarizeCall(call)}`}
                      onClick={() => setPending((list) => list.filter((_, i) => i !== index))}
                    >
                      <FiX />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="sheet-foot">
                <button type="button" className="btn" onClick={() => setPending([])} disabled={busy}>
                  Discard
                </button>
                <button type="button" className="btn btn-primary" onClick={confirmActions} disabled={busy}>
                  {busy ? "Applying…" : `Apply ${pending.length}`}
                </button>
              </div>
            </div>
          ) : null}

          {outcome ? (
            <div className="assistant-changes" role="status">
              <p className="capture-saved">
                {outcome.succeeded ? <FiCheck /> : null}
                {outcome.succeeded} change{outcome.succeeded === 1 ? "" : "s"} applied
                {outcome.failed.length ? `, ${outcome.failed.length} failed` : ""}.
              </p>

              {outcome.failed.map((entry, index) => (
                <p key={`${entry.tool}-${index}`} className="sheet-error">
                  <FiAlertCircle /> {entry.tool}: {entry.error}
                </p>
              ))}

              <p className="panel-note">Reopen the page to see the changes.</p>
            </div>
          ) : null}
        </Sheet>
      ) : null}
    </>
  );
}

export default AIAssistant;
