"use client";

import { useState, useEffect } from "react";

interface CalendarModalProps {
  feedUrl: string | null;
  defaultScope?: "all" | "exams";
  buttonLabel?: string;
}

export default function CalendarModal({
  feedUrl,
  defaultScope = "all",
  buttonLabel = "Calendar",
}: CalendarModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<"exact" | "allday">("exact");
  const [scope, setScope] = useState<"all" | "exams">(defaultScope);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const effectiveUrl = (() => {
    if (!feedUrl) return null;
    const params = new URLSearchParams();
    if (mode === "exact") params.set("mode", "exact");
    if (scope === "exams") params.set("scope", "exams");
    const qs = params.toString();
    return qs ? `${feedUrl}?${qs}` : feedUrl;
  })();

  function handleCopy() {
    if (!effectiveUrl) return;
    navigator.clipboard.writeText(effectiveUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const webcalUrl = effectiveUrl ? effectiveUrl.replace(/^https?:\/\//, "webcal://") : "";
  const googleCalendarUrl = effectiveUrl
    ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`
    : "";

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="btn-secondary"
        style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
        <span>{buttonLabel}</span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setIsOpen(false)}
          className="modal-overlay"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="card modal-card"
            style={{ width: "100%", maxWidth: "32rem", margin: 0 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1rem" }}>
              <div>
                <h2 style={{ margin: "0 0 0.25rem 0", fontSize: "1.35rem" }}>Calendar Feed (.ics)</h2>
                <p className="muted" style={{ margin: 0, fontSize: "0.875rem" }}>
                  Sinkronkan deadline SCELE, tugas manual, &amp; jadwal ujian SIBANGKU (lengkap dengan ruang, nomor kursi, dan reminder belajar H-3 / H-1 / 2j) ke Apple Calendar, Google Calendar, atau Outlook.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="btn-ghost"
                style={{ fontSize: "1.1rem", padding: "0.2rem 0.5rem", lineHeight: 1 }}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {effectiveUrl ? (
              <div>
                {/* Scope Toggle */}
                <div style={{ marginBottom: "0.85rem" }}>
                  <span style={{ display: "block", fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                    Cakupan Feed
                  </span>
                  <div className="segmented-control" style={{ width: "100%" }}>
                    <button
                      type="button"
                      onClick={() => setScope("all")}
                      className={`segmented-btn ${scope === "all" ? "active" : ""}`}
                      style={{ flex: 1 }}
                    >
                      Semua (Tugas + Ujian)
                    </button>
                    <button
                      type="button"
                      onClick={() => setScope("exams")}
                      className={`segmented-btn ${scope === "exams" ? "active" : ""}`}
                      style={{ flex: 1 }}
                    >
                      Khusus Ujian
                    </button>
                  </div>
                </div>

                {/* Exact vs All-day Mode Toggle */}
                <div style={{ marginBottom: "1rem" }}>
                  <span style={{ display: "block", fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                    Format Event
                  </span>
                  <div className="segmented-control" style={{ width: "100%" }}>
                    <button
                      type="button"
                      onClick={() => setMode("exact")}
                      className={`segmented-btn ${mode === "exact" ? "active" : ""}`}
                      style={{ flex: 1 }}
                    >
                      Jam Deadline Akurat (H-1 &amp; 2j)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("allday")}
                      className={`segmented-btn ${mode === "allday" ? "active" : ""}`}
                      style={{ flex: 1 }}
                    >
                      All-Day (H-1)
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: "1.25rem" }}>
                  <label htmlFor="feed-url-input" style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: "0.35rem" }}>
                    Private Feed URL
                  </label>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                    <input
                      id="feed-url-input"
                      type="text"
                      readOnly
                      value={effectiveUrl}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.82rem",
                        backgroundColor: "var(--surface-tertiary)",
                        flex: 1,
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleCopy}
                      className={copied ? "btn-secondary pill-green" : "btn-secondary"}
                      style={{ whiteSpace: "nowrap", fontWeight: 600 }}
                    >
                      {copied ? "✓ Copied" : "Copy link"}
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1.25rem" }}>
                  <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                    1-Click Subscribe
                  </span>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <a
                      href={webcalUrl}
                      className="btn btn-primary"
                      style={{ flex: 1, textDecoration: "none", fontSize: "0.84rem" }}
                    >
                      Apple Calendar / Outlook
                    </a>
                    <a
                      href={googleCalendarUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary"
                      style={{ flex: 1, textDecoration: "none", fontSize: "0.84rem" }}
                    >
                      Google Calendar ↗
                    </a>
                    <a
                      href="/api/exams/ics"
                      className="btn btn-secondary"
                      style={{ textDecoration: "none", fontSize: "0.84rem" }}
                      title="Download file .ics khusus jadwal ujian untuk langsung import ke aplikasi kalender"
                    >
                      ⬇ Download .ics Ujian
                    </a>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "1rem", borderTop: "1px solid var(--border-subtle)" }}>
                  <span className="muted" style={{ fontSize: "0.78rem" }}>Link ini privat — jangan dibagikan.</span>
                  <form action="/api/calendar/regenerate" method="POST">
                    <button type="submit" className="btn-ghost" style={{ fontSize: "0.8rem", color: "var(--system-red)" }}>
                      Regenerate link
                    </button>
                  </form>
                </div>
              </div>
            ) : (
              <div>
                <p className="muted" style={{ marginBottom: "1rem" }}>
                  Generate private link `.ics` untuk menyinkronkan semua deadline ke aplikasi kalendermu.
                </p>
                <form action="/api/calendar/regenerate" method="POST">
                  <button type="submit" className="btn-primary">
                    Generate Calendar Feed
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
