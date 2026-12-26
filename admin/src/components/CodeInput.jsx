/** The 6-digit code from an authenticator app. */
export default function CodeInput() {
  return (
    <label className="field">
      <span>6-digit code</span>
      <input type="text" className="code-input" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} title="6 digits" required autoFocus />
    </label>
  );
}
