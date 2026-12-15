import { useState } from "react";
import { changePassword } from "../services/api.js";
import { fetchCsrfToken } from "../services/api.js";

export default function ForcedPasswordChange({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) { setError("Passwords do not match."); return; }
    if (next.length < 8) { setError("New password must be at least 8 characters."); return; }
    setBusy(true); setError(null);
    try {
      const csrf = await fetchCsrfToken();
      await changePassword(current, next, csrf);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="samds-modal-backdrop">
      <form className="samds-modal sam-forced-password-modal" onSubmit={submit}>
        <header className="sam-forced-password-header">
          <h2>Change temporary password</h2>
          <p>You must replace your temporary password before continuing.</p>
        </header>
        <div className="sam-auth-field">
          <label className="sam-auth-label" htmlFor="forced-current-password">Current password</label>
          <div className="sam-auth-input-wrap">
            <input id="forced-current-password" className="sam-auth-input" type={showCurrent ? "text" : "password"} value={current} onChange={(e) => setCurrent(e.target.value)} required />
            <button type="button" className="sam-auth-toggle" onClick={() => setShowCurrent((v) => !v)} aria-label={showCurrent ? "Hide password" : "Show password"}>{showCurrent ? "Hide" : "Show"}</button>
          </div>
        </div>
        <div className="sam-auth-field">
          <label className="sam-auth-label" htmlFor="forced-new-password">New password</label>
          <div className="sam-auth-input-wrap">
            <input id="forced-new-password" className="sam-auth-input" type={showNext ? "text" : "password"} value={next} onChange={(e) => setNext(e.target.value)} required />
            <button type="button" className="sam-auth-toggle" onClick={() => setShowNext((v) => !v)} aria-label={showNext ? "Hide password" : "Show password"}>{showNext ? "Hide" : "Show"}</button>
          </div>
          <small className="sam-muted">Use at least 8 characters.</small>
        </div>
        <div className="sam-auth-field">
          <label className="sam-auth-label" htmlFor="forced-confirm-password">Confirm new password</label>
          <div className="sam-auth-input-wrap">
            <input id="forced-confirm-password" className="sam-auth-input" type={showConfirm ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            <button type="button" className="sam-auth-toggle" onClick={() => setShowConfirm((v) => !v)} aria-label={showConfirm ? "Hide password" : "Show password"}>{showConfirm ? "Hide" : "Show"}</button>
          </div>
        </div>
        {next && confirm && next !== confirm ? <p className="sam-auth-error">Passwords do not match.</p> : null}
        {error ? <p className="sam-auth-error" role="alert">{error}</p> : null}
        <div className="sam-actions">
          <button type="submit" className="sam-auth-btn" disabled={busy}>{busy ? "Saving..." : "Change password"}</button>
        </div>
      </form>
    </div>
  );
}