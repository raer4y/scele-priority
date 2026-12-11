"use client";

import { useState, useMemo } from "react";
import { formatDeadline, formatShortDate } from "@/lib/format-date";

export interface ArchivedTaskRow {
  id: string;
  title: string;
  courseDisplayName: string;
  courseColor: string;
  archivedState: string;
  submitted: boolean;
  graded: boolean;
  isSnoozed: boolean;
  snoozedUntil: string | null;
  dueAt: string | null;
  externalUrl: string | null;
}

export default function ArchivedClient({
  initialItems,
  timezone,
}: {
  initialItems: ArchivedTaskRow[];
  timezone: string;
}) {
  const [items, setItems] = useState<ArchivedTaskRow[]>(initialItems);
  const [tab, setTab] = useState<"all" | "submitted" | "hidden" | "snoozed">("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      all: items.length,
      submitted: items.filter((i) => i.submitted).length,
      hidden: items.filter((i) => !i.submitted && !i.isSnoozed).length,
      snoozed: items.filter((i) => i.isSnoozed).length,
    }),
    [items]
  );

  const filtered = useMemo(() => {
    if (tab === "submitted") return items.filter((i) => i.submitted);
    if (tab === "hidden") return items.filter((i) => !i.submitted && !i.isSnoozed);
    if (tab === "snoozed") return items.filter((i) => i.isSnoozed);
    return items;
  }, [items, tab]);

  async function handleRestoreOrUnsnooze(item: ArchivedTaskRow) {
    setBusyId(item.id);
    const action = item.isSnoozed ? "unsnooze" : "restore";
    try {
      const res = await fetch("/api/tasks/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ taskId: item.id, action }),
      });
      if (res.ok) {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      {/* Filter Tabs */}
      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "1.25rem" }}>
        {(
          [
            ["all", `Semua (${counts.all})`],
            ["submitted", `Submitted (${counts.submitted})`],
            ["hidden", `Diarsipkan (${counts.hidden})`],
            ["snoozed", `Snoozed (${counts.snoozed})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`filter-pill ${tab === key ? "active" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>Tidak ada item di kategori ini.</p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="table-container desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Course</th>
                  <th>Status</th>
                  <th>Due</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                        <span style={{ fontWeight: 600 }}>{item.title}</span>
                        {item.externalUrl && (
                          <a
                            href={item.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ext-link-icon"
                            title="Buka di SCELE"
                          >
                            ↗
                          </a>
                        )}
                      </div>
                    </td>
                    <td style={{ color: "var(--text-secondary)", fontSize: "0.86rem" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <span className="course-dot" style={{ backgroundColor: item.courseColor }} />
                        {item.courseDisplayName}
                      </span>
                    </td>
                    <td>
                      {item.isSnoozed ? (
                        <span className="pill pill-blue">
                          Snoozed s/d {formatShortDate(item.snoozedUntil, timezone)}
                        </span>
                      ) : item.submitted ? (
                        <span className="pill pill-green">Submitted</span>
                      ) : item.archivedState === "manual" ? (
                        <span className="pill pill-neutral">Manual</span>
                      ) : (
                        <span className="pill pill-neutral">Auto-hidden</span>
                      )}
                    </td>
                    <td style={{ fontSize: "0.85rem", whiteSpace: "nowrap" }}>
                      {formatDeadline(item.dueAt, timezone)}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleRestoreOrUnsnooze(item)}
                        className="btn-secondary"
                        style={{ padding: "0.28rem 0.65rem", fontSize: "0.8rem" }}
                      >
                        {busyId === item.id
                          ? "..."
                          : item.isSnoozed
                          ? "Unsnooze"
                          : "Restore"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="mobile-only mobile-task-list">
            {filtered.map((item) => (
              <div key={item.id} className="mobile-task-card">
                <div className="mobile-task-top">
                  <div className="mobile-task-badges">
                    {item.isSnoozed ? (
                      <span className="pill pill-blue">
                        Snoozed s/d {formatShortDate(item.snoozedUntil, timezone)}
                      </span>
                    ) : item.submitted ? (
                      <span className="pill pill-green">Submitted</span>
                    ) : (
                      <span className="pill pill-neutral">
                        {item.archivedState === "manual" ? "Manual" : "Auto-hidden"}
                      </span>
                    )}
                  </div>
                  <span className="mobile-task-due">{formatDeadline(item.dueAt, timezone)}</span>
                </div>

                <div className="mobile-task-title" style={{ display: "flex", justifyContent: "space-between", gap: "0.4rem" }}>
                  <span>{item.title}</span>
                  {item.externalUrl && (
                    <a href={item.externalUrl} target="_blank" rel="noopener noreferrer" className="ext-link-icon">
                      ↗
                    </a>
                  )}
                </div>

                <div className="mobile-task-course" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.4rem" }}>
                  <span className="mobile-course-tag" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                    <span className="course-dot" style={{ backgroundColor: item.courseColor }} />
                    {item.courseDisplayName}
                  </span>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleRestoreOrUnsnooze(item)}
                    className="btn-secondary"
                    style={{ fontSize: "0.78rem", padding: "0.3rem 0.7rem", minHeight: "34px" }}
                  >
                    {busyId === item.id ? "..." : item.isSnoozed ? "Unsnooze" : "Restore"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
