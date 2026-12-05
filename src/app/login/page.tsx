import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";

interface LoginPageProps {
  searchParams: Promise<{ error?: string; registered?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }

  const resolvedParams = await searchParams;
  const error = resolvedParams.error;
  const registered = resolvedParams.registered;

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        <div style={{ textAlign: "center", marginBottom: "1.75rem" }}>
          <div style={{ display: "inline-flex", alignItems: "baseline", gap: "0.35rem", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "1.35rem", fontWeight: 700, letterSpacing: "-0.03em" }}>SCELE</span>
            <span style={{ fontSize: "1.05rem", fontWeight: 400, color: "var(--text-secondary)" }}>Priority</span>
          </div>
          <h1>Log in</h1>
          <p className="muted" style={{ margin: 0 }}>Access your tasks, courses, and grades.</p>
        </div>
        
        {error && <p className="error" style={{ textAlign: "center" }}>{error}</p>}
        {registered && <p className="success" style={{ textAlign: "center" }}>Account created successfully. Please log in.</p>}

        <form action="/api/auth/login" method="POST">
          <div className="form-group">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              name="username"
              type="text"
              required
              autoComplete="username"
              placeholder="e.g. johndoe"
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••••••"
            />
          </div>

          <div style={{ marginBottom: "1.5rem" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", color: "var(--text-primary)" }}>
              <input type="checkbox" name="rememberMe" value="true" />
              <span>Remember me on this device</span>
            </label>
          </div>

          <button type="submit" style={{ width: "100%", padding: "0.65rem 1rem", fontSize: "0.95rem" }}>
            Log in
          </button>
        </form>

        <div style={{ marginTop: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <Link href="/signup" style={{ fontSize: "0.875rem" }}>
            Create an account
          </Link>
          <Link href="/recover" className="muted" style={{ fontSize: "0.85rem" }}>
            Forgot password? Use a recovery code
          </Link>
        </div>
      </div>
    </div>
  );
}
