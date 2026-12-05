"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function SignupPage() {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const username = formData.get("username") as string;
    const password = formData.get("password") as string;
    const confirmPassword = formData.get("confirmPassword") as string;

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, confirmPassword }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create account");
        setLoading(false);
        return;
      }

      setCodes(data.recoveryCodes);
    } catch (err: any) {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function copyCodes() {
    if (!codes) return;
    navigator.clipboard.writeText(codes.join("\n"));
    alert("Recovery codes copied to clipboard!");
  }

  function downloadCodes() {
    if (!codes) return;
    const element = document.createElement("a");
    const file = new Blob([codes.join("\n")], { type: "text/plain" });
    element.href = URL.createObjectURL(file);
    element.download = "scele-recovery-codes.txt";
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  }

  if (codes) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card" style={{ maxWidth: "30rem" }}>
          <div style={{ textAlign: "center", marginBottom: "1.25rem" }}>
            <span className="pill pill-orange" style={{ marginBottom: "0.5rem" }}>Action Required</span>
            <h1>Recovery Codes</h1>
            <p className="muted">
              Losing both your password and your recovery codes means your account cannot be recovered.
              Save these 8 single-use codes safely right now.
            </p>
          </div>

          <pre style={{
            border: "1px solid var(--border-light)",
            padding: "1rem",
            backgroundColor: "var(--surface-tertiary)",
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "0.5rem",
            textAlign: "center",
            fontWeight: 600,
            marginBottom: "1rem",
          }}>
            {codes.map((code, idx) => (
              <div key={idx} style={{ padding: "0.25rem", background: "var(--surface-secondary)", borderRadius: "var(--radius-xs)" }}>
                {code}
              </div>
            ))}
          </pre>

          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem" }}>
            <button type="button" className="btn-secondary" onClick={copyCodes} style={{ flex: 1 }}>
              Copy codes
            </button>
            <button type="button" className="btn-secondary" onClick={downloadCodes} style={{ flex: 1 }}>
              Download (.txt)
            </button>
          </div>

          <div style={{ marginBottom: "1.5rem" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", color: "var(--text-primary)" }}>
              <input
                type="checkbox"
                checked={saved}
                onChange={(e) => setSaved(e.target.checked)}
              />
              <span>I have saved these recovery codes in a safe place</span>
            </label>
          </div>

          <button
            type="button"
            className="btn-primary"
            disabled={!saved}
            onClick={() => router.push("/login?registered=true")}
            style={{ width: "100%", padding: "0.65rem 1rem", opacity: saved ? 1 : 0.5 }}
          >
            Continue to Log in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
          <div style={{ display: "inline-flex", alignItems: "baseline", gap: "0.35rem", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "1.35rem", fontWeight: 700, letterSpacing: "-0.03em" }}>SCELE</span>
            <span style={{ fontSize: "1.05rem", fontWeight: 400, color: "var(--text-secondary)" }}>Priority</span>
          </div>
          <h1>Create account</h1>
          <p className="muted" style={{ margin: 0 }}>Start organizing your semester workload.</p>
        </div>

        {error && <p className="error" style={{ textAlign: "center" }}>{error}</p>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="username">Username (3–32 characters)</label>
            <input
              id="username"
              name="username"
              type="text"
              required
              autoComplete="username"
              placeholder="letters, numbers, underscores"
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password (minimum 12 characters)</label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="new-password"
              placeholder="••••••••••••"
            />
          </div>

          <div className="form-group" style={{ marginBottom: "1.5rem" }}>
            <label htmlFor="confirmPassword">Confirm password</label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              required
              autoComplete="new-password"
              placeholder="••••••••••••"
            />
          </div>

          <button type="submit" disabled={loading} style={{ width: "100%", padding: "0.65rem 1rem", fontSize: "0.95rem" }}>
            {loading ? "Creating account..." : "Sign up"}
          </button>
        </form>

        <div style={{ marginTop: "1.5rem", textAlign: "center" }}>
          <Link href="/login" style={{ fontSize: "0.875rem" }}>
            Already have an account? Log in
          </Link>
        </div>
      </div>
    </div>
  );
}
