import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { sceleConnections, sessions, auditLog, users } from "@/lib/db/schema";
import Navigation from "@/components/Navigation";
import ConfirmForm from "@/components/ConfirmForm";
import CopyFeedButton from "@/components/CopyFeedButton";
import { getFeedToken } from "@/lib/calendar/feed";
import { NEW_RECOVERY_CODES_COOKIE } from "@/lib/auth/password";
import { TIMEZONE_OPTIONS } from "@/lib/timezones";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq, desc } from "drizzle-orm";
import Link from "next/link";
import SceleGuideModal from "@/components/SceleGuideModal";
import PushNotificationManager from "@/components/PushNotificationManager";

interface SettingsPageProps {
  searchParams: Promise<{ error?: string; success?: string }>;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolved = await searchParams;
  const errorMsg = resolved.error;
  const successMsg = resolved.success;

  const db = await getDb();

  // 1. Fetch connection
  const connList = await db
    .select()
    .from(sceleConnections)
    .where(eq(sceleConnections.userId, user.id));
  const connection = connList[0];

  // 2. Fetch active sessions
  const activeSessions = await db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, user.id))
    .orderBy(desc(sessions.lastSeenAt));

  // 3. Fetch audit log
  const auditLogs = await db
    .select()
    .from(auditLog)
    .where(eq(auditLog.userId, user.id))
    .orderBy(desc(auditLog.createdAt))
    .limit(20);

  const feedToken = await getFeedToken(user.id);
  const newRecoveryCodes = ((await cookies()).get(NEW_RECOVERY_CODES_COOKIE)?.value ?? "")
    .split(" ")
    .filter(Boolean);
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "localhost:3000";
  const protocol = /^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https";
  const feedUrl = feedToken ? `${protocol}://${host}/api/calendar/${feedToken}` : null;

  return (
    <div>
      <Navigation />

      <main className="app-container">
        <div style={{ marginBottom: "1.5rem" }}>
          <h1>Settings</h1>
          <p className="muted" style={{ margin: 0 }}>
            Manage SCELE sync, connected devices, security keys, and account preferences.
          </p>
        </div>

        {errorMsg && <p className="error">{errorMsg}</p>}
        {successMsg && <p className="success">{successMsg}</p>}

        {/* Section 1: Connect SCELE */}
        <h2>Connect SCELE</h2>
        <div className="card">
          <p className="muted" style={{ marginBottom: "1rem" }}>
            Your SCELE key allows this app to read courses, upcoming assignments, and grades on your behalf.
            The key is encrypted at rest using AES-256-GCM and never sent to the browser.
          </p>

          {connection ? (
            <div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "1.5rem", alignItems: "center", marginBottom: "1.25rem", padding: "0.75rem", background: "var(--surface-tertiary)", borderRadius: "var(--radius-sm)" }}>
                <div>
                  <span className="muted" style={{ display: "block", fontSize: "0.75rem" }}>Connection Status</span>
                  <span className={`pill ${connection.status === "connected" ? "pill-green" : "pill-red"}`}>
                    {connection.status === "connected" ? "Connected" : connection.status}
                  </span>
                </div>
                <div>
                  <span className="muted" style={{ display: "block", fontSize: "0.75rem" }}>Moodle Account</span>
                  <strong>{connection.moodleFullName || "Unknown user"}</strong> ({connection.moodleSiteName || "SCELE"})
                </div>
                <div>
                  <span className="muted" style={{ display: "block", fontSize: "0.75rem" }}>Key Security</span>
                  <code>••••••••••••••••••••••••••••••••</code>
                </div>
              </div>

              <form action="/api/scele/disconnect" method="POST" style={{ marginBottom: "1.5rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", marginBottom: "0.75rem" }}>
                  <input type="checkbox" name="purgeData" value="true" />
                  <span>Also purge all cached SCELE courses, tasks, and grades</span>
                </label>
                <button type="submit" className="btn-danger">
                  Disconnect SCELE
                </button>
              </form>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", borderTop: "1px solid var(--border-light)", paddingTop: "1.25rem", marginTop: "1.5rem", marginBottom: "0.75rem" }}>
                <h3 style={{ margin: 0 }}>Replace Security Key</h3>
                <SceleGuideModal buttonText="Where to find key 📸" className="btn btn-ghost" style={{ fontSize: "0.8rem" }} />
              </div>
              <form action="/api/scele/connect" method="POST" style={{ maxWidth: "28rem" }}>
                <div className="form-group">
                  <label htmlFor="replace-token">New 32-character Hex Key</label>
                  <input
                    id="replace-token"
                    name="token"
                    type="password"
                    required
                    maxLength={32}
                    placeholder="Paste new 32-char key"
                  />
                </div>
                <button type="submit" className="btn-secondary" style={{ marginTop: "0.25rem" }}>Replace key</button>
              </form>
            </div>
          ) : (
            <div>
              <div style={{ padding: "0.85rem 1.1rem", background: "var(--surface-tertiary)", borderRadius: "var(--radius-sm)", marginBottom: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem", marginBottom: "0.4rem" }}>
                  <strong>How to get your key:</strong>
                  <SceleGuideModal buttonText="Visual Step-by-Step Guide 📸" />
                </div>
                <ol className="muted" style={{ paddingLeft: "1.2rem", margin: 0, lineHeight: 1.6 }}>
                  <li>Open SCELE and log in.</li>
                  <li>Go to <em>Profile → Preferences → Security keys</em>.</li>
                  <li>Copy the key for <strong>Moodle mobile web service</strong>.</li>
                </ol>
              </div>

              <form action="/api/scele/connect" method="POST" style={{ maxWidth: "28rem" }}>
                <div className="form-group">
                  <label htmlFor="token">SCELE Security Key (32-character hex)</label>
                  <input
                    id="token"
                    name="token"
                    type="password"
                    required
                    maxLength={32}
                    placeholder="Paste 32-char security key"
                  />
                </div>
                <button type="submit" className="btn-primary" style={{ marginTop: "0.25rem" }}>Connect SCELE</button>
              </form>
            </div>
          )}
        </div>

        {/* Section 2: SCELE diagnostics */}
        <h2>SCELE diagnostics</h2>
        <p className="muted">
          Diagnostic access status for each required Moodle Web Service function (no sensitive payload data shown).
        </p>

        {(() => {
          const diag = (connection?.diagnostics as Record<string, "ok" | "denied">) || {};
          const requiredFunctions = [
            { fn: "core_webservice_get_site_info", label: "Identify user" },
            { fn: "core_enrol_get_users_courses", label: "Enrolled courses" },
            { fn: "core_calendar_get_action_events_by_timesort", label: "Upcoming deadlines" },
            { fn: "mod_assign_get_assignments", label: "Assignments per course" },
            { fn: "mod_assign_get_submission_status", label: "Submission status" },
            { fn: "gradereport_overview_get_course_grades", label: "Course totals" },
            { fn: "gradereport_user_get_grade_items", label: "Grade items per course" },
          ];

          return (
            <>
              {/* Desktop Diagnostics Table */}
              <div className="table-container desktop-only">
                <table>
                  <thead>
                    <tr>
                      <th>Moodle Function</th>
                      <th>Purpose</th>
                      <th style={{ textAlign: "right", whiteSpace: "nowrap" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requiredFunctions.map(({ fn, label }) => {
                      const status = connection ? (diag[fn] || "ok") : "not connected";
                      return (
                        <tr key={fn}>
                          <td><code>{fn}</code></td>
                          <td>{label}</td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <span className={`pill ${status === "ok" ? "pill-green" : status === "denied" ? "pill-red" : "pill-neutral"}`}>
                              {status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Diagnostics Cards */}
              <div className="mobile-only" style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1.5rem" }}>
                {requiredFunctions.map(({ fn, label }) => {
                  const status = connection ? (diag[fn] || "ok") : "not connected";
                  return (
                    <div key={fn} className="card" style={{ padding: "0.75rem 0.95rem", margin: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: "0.88rem", color: "var(--text-primary)" }}>{label}</div>
                        <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "0.15rem" }}>
                          {fn}
                        </div>
                      </div>
                      <span className={`pill ${status === "ok" ? "pill-green" : status === "denied" ? "pill-red" : "pill-neutral"}`} style={{ fontSize: "0.75rem", flexShrink: 0 }}>
                        {status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          );
        })()}

        {/* Section 3: Calendar feed */}
        <h2>Calendar feed</h2>
        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
          <div>
            <strong style={{ fontSize: "0.95rem" }}>Calendar Feed (iCalendar Sync)</strong>
            <p className="muted" style={{ margin: "0.2rem 0 0 0", fontSize: "0.85rem" }}>
              {feedUrl
                ? "Private calendar link is active. Subscribe to auto-sync assignments with Google Calendar, Apple Calendar, or Outlook."
                : "Calendar feed is not generated yet. Configure it on the Dashboard."}
            </p>
          </div>
          <Link href="/" className="btn btn-secondary" style={{ fontSize: "0.85rem", whiteSpace: "nowrap" }}>
            Manage in Dashboard →
          </Link>
        </div>

        {/* Section 4: Push Notifications */}
        <h2>Push Notifications</h2>
        <p className="muted" style={{ margin: "0 0 0.5rem 0" }}>
          Get background alerts for upcoming deadlines and grades on mobile and desktop.
        </p>
        <PushNotificationManager />

        {/* Section 5: Active Sessions */}
        <h2>Sessions</h2>
        <p className="muted">Devices currently authenticated to your account.</p>

        {/* Desktop Sessions Table */}
        <div className="table-container desktop-only">
          <table>
            <thead>
              <tr>
                <th>Device / Browser</th>
                <th style={{ whiteSpace: "nowrap" }}>Type</th>
                <th style={{ whiteSpace: "nowrap" }}>Last Active</th>
                <th style={{ textAlign: "right", whiteSpace: "nowrap" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {activeSessions.map((s: any) => {
                const isCurrent = s.id === user.sessionId;
                return (
                  <tr key={s.id}>
                    <td>
                      <span style={{ fontWeight: 500 }}>{s.userAgent || "Unknown device"}</span>
                      {isCurrent && <span className="pill pill-blue" style={{ marginLeft: "0.5rem" }}>This Device</span>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <span className="pill pill-neutral">{s.rememberMe ? "30-day sliding" : "12-hour session"}</span>
                    </td>
                    <td style={{ fontSize: "0.85rem", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                      {new Date(s.lastSeenAt).toLocaleString("en-US", { timeZone: user.timezone })}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <form action="/api/settings/session" method="POST" className="inline-form">
                        <input type="hidden" name="action" value="revoke" />
                        <input type="hidden" name="sessionId" value={s.id} />
                        <button type="submit" disabled={isCurrent} className="btn-ghost" style={{ padding: "0.2rem 0.5rem", fontSize: "0.8rem", color: "var(--system-red)" }}>
                          Sign out
                        </button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Sessions Cards */}
        <div className="mobile-only" style={{ display: "flex", flexDirection: "column", gap: "0.6rem", marginBottom: "1rem" }}>
          {activeSessions.map((s: any) => {
            const isCurrent = s.id === user.sessionId;
            return (
              <div key={s.id} className="card" style={{ padding: "0.85rem 1rem", margin: 0, display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                  <div style={{ fontWeight: 600, fontSize: "0.88rem", color: "var(--text-primary)", flex: 1 }}>
                    {s.userAgent || "Unknown device"}
                  </div>
                  {isCurrent && <span className="pill pill-blue" style={{ fontSize: "0.7rem", flexShrink: 0 }}>This Device</span>}
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                  <span>{s.rememberMe ? "30-day session" : "12-hour session"}</span>
                  <span>{new Date(s.lastSeenAt).toLocaleString("en-US", { timeZone: user.timezone })}</span>
                </div>
                {!isCurrent && (
                  <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: "0.4rem", borderTop: "1px solid var(--border-subtle)", marginTop: "0.2rem" }}>
                    <form action="/api/settings/session" method="POST" className="inline-form">
                      <input type="hidden" name="action" value="revoke" />
                      <input type="hidden" name="sessionId" value={s.id} />
                      <button type="submit" className="btn-ghost" style={{ padding: "0.25rem 0.6rem", fontSize: "0.78rem", color: "var(--system-red)" }}>
                        Sign out device
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <form action="/api/settings/session" method="POST" style={{ marginBottom: "2rem" }}>
          <input type="hidden" name="action" value="revoke_all" />
          <button type="submit" className="btn-secondary" style={{ width: "100%" }}>Sign out everywhere</button>
        </form>

        {/* Section 5: Security */}
        <h2>Security</h2>
        <div className="card">
          {newRecoveryCodes.length > 0 && (
            <div className="glass-banner" style={{ borderLeft: "4px solid var(--system-green)", marginBottom: "1.25rem", display: "block" }}>
              <p style={{ fontWeight: 600, color: "var(--system-green)", marginBottom: "0.5rem" }}>
                New Recovery Codes Generated
              </p>
              <p className="muted">Save these codes in a safe place. They will disappear when you dismiss this box.</p>
              <pre style={{
                background: "var(--surface-tertiary)",
                padding: "0.75rem",
                borderRadius: "var(--radius-sm)",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "0.35rem",
                marginBottom: "0.75rem",
              }}>
                {newRecoveryCodes.map((code) => (
                  <code key={code} style={{ textAlign: "center" }}>{code}</code>
                ))}
              </pre>
              <form action="/api/settings/security" method="POST">
                <input type="hidden" name="action" value="dismiss_new_codes" />
                <button type="submit" className="btn-primary" style={{ fontSize: "0.85rem" }}>I have saved these codes</button>
              </form>
            </div>
          )}

          <h3 style={{ marginTop: 0 }}>Change Password</h3>
          <form action="/api/settings/security" method="POST" style={{ maxWidth: "28rem", marginBottom: "2rem" }}>
            <input type="hidden" name="action" value="change_password" />
            <div className="form-group">
              <label htmlFor="currentPassword">Current password</label>
              <input
                id="currentPassword"
                name="currentPassword"
                type="password"
                required
                placeholder="Enter current password"
              />
            </div>
            <div className="form-group">
              <label htmlFor="newPassword">New password (minimum 12 characters)</label>
              <input
                id="newPassword"
                name="newPassword"
                type="password"
                required
                placeholder="Enter new password"
              />
            </div>
            <button type="submit" className="btn-secondary" style={{ marginTop: "0.25rem" }}>
              Update password
            </button>
          </form>

          <h3 style={{ borderTop: "1px solid var(--border-light)", paddingTop: "1.5rem" }}>Regenerate Recovery Codes</h3>
          <p className="muted" style={{ marginBottom: "1rem" }}>
            Regenerating will invalidate all your previous recovery codes. Enter your password to confirm.
          </p>
          <form action="/api/settings/security" method="POST" style={{ maxWidth: "28rem" }}>
            <input type="hidden" name="action" value="regenerate_codes" />
            <div className="form-group">
              <label htmlFor="confirmPwForCodes">Password</label>
              <input
                id="confirmPwForCodes"
                name="password"
                type="password"
                required
                placeholder="Enter your password"
              />
            </div>
            <button type="submit" className="btn-secondary" style={{ marginTop: "0.25rem" }}>
              Generate new recovery codes
            </button>
          </form>
        </div>

        {/* Section 6: Activity Log */}
        <h2>Activity log</h2>
        {auditLogs.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>No recent activity.</p>
          </div>
        ) : (
          <>
            {/* Desktop Activity Table */}
            <div className="table-container desktop-only">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log: any) => (
                    <tr key={log.id}>
                      <td style={{ fontSize: "0.85rem", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                        {new Date(log.createdAt).toLocaleString("en-US", { timeZone: user.timezone })}
                      </td>
                      <td><code>{log.action}</code></td>
                      <td className="muted">{log.details || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Activity Cards */}
            <div className="mobile-only" style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1.5rem" }}>
              {auditLogs.map((log: any) => (
                <div key={log.id} className="card" style={{ padding: "0.75rem 0.95rem", margin: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBottom: "0.25rem" }}>
                    <code style={{ fontSize: "0.78rem" }}>{log.action}</code>
                    <span style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>
                      {new Date(log.createdAt).toLocaleString("en-US", { timeZone: user.timezone })}
                    </span>
                  </div>
                  {log.details && (
                    <p className="muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.4 }}>
                      {log.details}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Section 7: Time Zone */}
        <h2>Time zone</h2>
        <div className="card">
          <form action="/api/settings/timezone" method="POST" style={{ maxWidth: "28rem" }}>
            <div className="form-group">
              <label htmlFor="timezone">Display time zone</label>
              <select id="timezone" name="timezone" defaultValue={user.timezone}>
                {TIMEZONE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-secondary" style={{ marginTop: "0.25rem" }}>
              Save time zone
            </button>
          </form>
        </div>

        {/* Section 8: Delete Account */}
        <h2>Delete account</h2>
        <div className="card" style={{ borderLeft: "4px solid var(--system-red)" }}>
          <p className="error" style={{ margin: "0 0 1rem 0" }}>
            <strong>Danger zone:</strong> Permanently deletes your user account, all cached courses, tasks, grades, and your encrypted SCELE token.
          </p>
          <ConfirmForm
            action="/api/settings/delete-account"
            method="POST"
            message="Are you absolutely sure you want to delete your account? This action cannot be undone."
          >
            <div style={{ maxWidth: "28rem" }}>
              <div className="form-group">
                <label htmlFor="confirmPasswordDelete">Enter password to confirm deletion</label>
                <input
                  id="confirmPasswordDelete"
                  name="password"
                  type="password"
                  required
                  placeholder="Enter your account password"
                />
              </div>
              <button type="submit" className="btn-danger" style={{ marginTop: "0.25rem" }}>
                Permanently delete my account
              </button>
            </div>
          </ConfirmForm>
        </div>
      </main>
    </div>
  );
}
