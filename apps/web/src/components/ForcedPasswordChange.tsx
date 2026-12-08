import { useState } from "react";
import { changePassword } from "../services/api.js";
import { fetchCsrfToken } from "../services/api.js";

export default function ForcedPasswordChange({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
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
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999 }}>
      <form onSubmit={submit} style={{ background: "#fff", padding: 24, borderRadius: 8, width: 400, display: "flex", flexDirection: "column", gap: 12 }}>
        <h2>Change Password</h2>
        <p>You must change your temporary password before continuing.</p>
        <input type="password" placeholder="Current (temporary) password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <input type="password" placeholder="New password" value={next} onChange={(e) => setNext(e.target.value)} required />
        <input type="password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        {error ? <p style={{ color: "#b91c1c" }}>{error}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Saving..." : "Change Password"}</button>
      </form>
    </div>
  );
}
