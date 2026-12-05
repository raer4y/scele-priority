import Link from "next/link";

interface RecoverPageProps {
  searchParams: Promise<{ error?: string; success?: string }>;
}

export default async function RecoverPage({ searchParams }: RecoverPageProps) {
  const resolved = await searchParams;
  const error = resolved.error;
  const success = resolved.success;

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
          <div style={{ display: "inline-flex", alignItems: "baseline", gap: "0.35rem", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "1.35rem", fontWeight: 700, letterSpacing: "-0.03em" }}>SCELE</span>
            <span style={{ fontSize: "1.05rem", fontWeight: 400, color: "var(--text-secondary)" }}>Priority</span>
          </div>
          <h1>Account Recovery</h1>
          <p className="muted" style={{ margin: 0 }}>Reset your password with a single-use code.</p>
        </div>

        {error && <p className="error" style={{ textAlign: "center" }}>{error}</p>}
        {success && (
          <div style={{ textAlign: "center", marginBottom: "1.5rem" }}>
            <p className="success">Your password has been reset successfully.</p>
            <Link href="/login" className="btn btn-primary" style={{ display: "inline-block", marginTop: "0.5rem" }}>
              Proceed to Log in
            </Link>
          </div>
        )}

        {!success && (
          <form action="/api/auth/recover" method="POST">
            <div className="form-group">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                name="username"
                type="text"
                required
                autoComplete="username"
                placeholder="Enter your username"
              />
            </div>

            <div className="form-group">
              <label htmlFor="recoveryCode">Recovery code</label>
              <input
                id="recoveryCode"
                name="recoveryCode"
                type="text"
                required
                placeholder="XXXX-XXXX"
                style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.05em" }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: "1.5rem" }}>
              <label htmlFor="newPassword">New password (minimum 12 characters)</label>
              <input
                id="newPassword"
                name="newPassword"
                type="password"
                required
                autoComplete="new-password"
                placeholder="••••••••••••"
              />
            </div>

            <button type="submit" style={{ width: "100%", padding: "0.65rem 1rem", fontSize: "0.95rem" }}>
              Reset password
            </button>
          </form>
        )}

        <div style={{ marginTop: "1.5rem", textAlign: "center" }}>
          <Link href="/login" style={{ fontSize: "0.875rem" }}>
            Back to log in
          </Link>
        </div>
      </div>
    </div>
  );
}
