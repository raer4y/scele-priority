"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cleanCourseName } from "@/lib/course-name";
import { COURSE_COLOR_PALETTE } from "@/lib/format-date";

export interface CourseData {
  id: string;
  name: string;
  nickname: string;
  color: string;
  term: string | null;
  priority: string;
  visible: boolean;
  muted: boolean;
  sceleUrl?: string;
}

interface CoursesManagerProps {
  initialCourses: CourseData[];
  initialIncludeOlderTerms: boolean;
}

export default function CoursesManager({
  initialCourses,
  initialIncludeOlderTerms,
}: CoursesManagerProps) {
  const router = useRouter();
  const [coursesList, setCoursesList] = useState<CourseData[]>(initialCourses);
  const [includeOlderTerms, setIncludeOlderTerms] = useState(initialIncludeOlderTerms);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [globalStatus, setGlobalStatus] = useState<string | null>(null);

  const displayedCourses = includeOlderTerms
    ? coursesList
    : coursesList.filter((c) => c.term !== "Past Term");

  function flashStatus(msg: string) {
    setGlobalStatus(msg);
    setTimeout(() => {
      setGlobalStatus((prev) => (prev === msg ? null : prev));
    }, 2500);
  }

  async function handleToggleOlderTerms(newVal: boolean) {
    setIncludeOlderTerms(newVal);
    flashStatus("Saving filter preference...");
    try {
      const res = await fetch("/api/courses/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeOlderTerms: newVal }),
      });
      if (res.ok) {
        flashStatus("Filter preference saved ✓");
        router.refresh();
      } else {
        flashStatus("Failed to save filter preference");
      }
    } catch {
      flashStatus("Network error saving preference");
    }
  }

  async function handleCourseChange(courseId: string, updates: Partial<CourseData>, persist = true) {
    setCoursesList((prev) =>
      prev.map((c) => (c.id === courseId ? { ...c, ...updates } : c))
    );
    if (!persist) return;

    setSavingId(courseId);
    try {
      const res = await fetch("/api/courses/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, ...updates }),
      });

      if (res.ok) {
        flashStatus("Changes saved ✓");
      } else {
        flashStatus("Failed to save changes");
      }
    } catch {
      flashStatus("Network error saving course");
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveAll() {
    flashStatus("Saving all courses...");
    try {
      const res = await fetch("/api/courses/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          includeOlderTerms,
          courses: coursesList.map((c) => ({
            id: c.id,
            visible: c.visible,
            priority: c.priority,
            nickname: c.nickname,
            color: c.color,
            muted: c.muted,
          })),
        }),
      });

      if (res.ok) {
        flashStatus("All changes saved ✓");
        router.refresh();
      } else {
        flashStatus("Failed to save changes");
      }
    } catch {
      flashStatus("Network error saving changes");
    }
  }

  return (
    <div>
      {/* Filter Preference & Master Save Bar */}
      <div className="card" style={{ marginBottom: "1.5rem" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.6rem",
              cursor: "pointer",
              margin: 0,
              color: "var(--text-primary)",
              userSelect: "none",
            }}
          >
            <input
              type="checkbox"
              checked={includeOlderTerms}
              onChange={(e) => handleToggleOlderTerms(e.target.checked)}
              style={{ width: "1.1rem", height: "1.1rem", cursor: "pointer" }}
            />
            <span style={{ fontWeight: 500 }}>
              Include older terms (past academic semesters)
            </span>
          </label>

          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {globalStatus && (
              <span
                style={{
                  fontSize: "0.85rem",
                  color: globalStatus.includes("✓") ? "var(--system-green)" : "var(--text-secondary)",
                  fontWeight: 500,
                }}
              >
                {globalStatus}
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveAll}
              className="btn-secondary"
              style={{ fontSize: "0.85rem", padding: "0.45rem 0.9rem" }}
            >
              Save all changes
            </button>
          </div>
        </div>
      </div>

      {displayedCourses.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No courses found. Connect your key in Settings or click Sync on the dashboard.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="table-container desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Course &amp; Nickname</th>
                  <th>Color</th>
                  <th>Priority</th>
                  <th>Notif</th>
                  <th>Visible</th>
                  <th style={{ textAlign: "right", minWidth: "4.5rem" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {displayedCourses.map((c) => {
                  const isItemSaving = savingId === c.id;
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                            <span className="course-dot" style={{ backgroundColor: c.color }} />
                            <span style={{ fontWeight: 600 }}>{cleanCourseName(c.name)}</span>
                            {c.sceleUrl && (
                              <a
                                href={c.sceleUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ext-link-icon"
                                title="Buka course di SCELE"
                              >
                                ↗
                              </a>
                            )}
                          </div>
                          <input
                            type="text"
                            value={c.nickname}
                            maxLength={32}
                            placeholder="Alias singkat (mis. DDP 1, PSD)"
                            onChange={(e) => handleCourseChange(c.id, { nickname: e.target.value }, false)}
                            onBlur={(e) => handleCourseChange(c.id, { nickname: e.target.value }, true)}
                            style={{
                              maxWidth: "15rem",
                              padding: "0.28rem 0.55rem",
                              fontSize: "0.8rem",
                              minHeight: "30px",
                            }}
                          />
                        </div>
                      </td>

                      <td>
                        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", maxWidth: "7rem" }}>
                          {COURSE_COLOR_PALETTE.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => handleCourseChange(c.id, { color: hex })}
                              aria-label={`Color ${hex}`}
                              style={{
                                width: "18px",
                                height: "18px",
                                borderRadius: "50%",
                                backgroundColor: hex,
                                border: c.color === hex ? "2px solid var(--text-primary)" : "2px solid transparent",
                                cursor: "pointer",
                                padding: 0,
                                minHeight: "18px",
                              }}
                            />
                          ))}
                        </div>
                      </td>

                      <td>
                        <select
                          value={c.priority}
                          onChange={(e) => handleCourseChange(c.id, { priority: e.target.value })}
                          style={{ width: "auto", minWidth: "6.5rem", minHeight: "36px", padding: "0.35rem 0.55rem", fontSize: "0.85rem" }}
                        >
                          <option value="low">Low</option>
                          <option value="normal">Normal</option>
                          <option value="high">High</option>
                        </select>
                      </td>

                      <td>
                        <button
                          type="button"
                          onClick={() => handleCourseChange(c.id, { muted: !c.muted })}
                          className={`btn-chip ${c.muted ? "" : "active-blue"}`}
                          title={c.muted ? "Notif matkul ini di-mute" : "Notif matkul ini aktif"}
                        >
                          {c.muted ? "🔕 Muted" : "🔔 On"}
                        </button>
                      </td>

                      <td>
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            minHeight: "36px",
                            gap: "0.45rem",
                            margin: 0,
                            cursor: "pointer",
                            userSelect: "none",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={c.visible}
                            onChange={(e) => handleCourseChange(c.id, { visible: e.target.checked })}
                            style={{ width: "1.05rem", height: "1.05rem", cursor: "pointer" }}
                          />
                          <span style={{ fontWeight: 500, fontSize: "0.85rem", color: c.visible ? "var(--text-primary)" : "var(--text-tertiary)" }}>
                            {c.visible ? "Show" : "Hide"}
                          </span>
                        </label>
                      </td>

                      <td style={{ textAlign: "right", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                        {isItemSaving ? (
                          <span style={{ color: "var(--accent-color)" }}>Saving...</span>
                        ) : (
                          <span style={{ color: c.visible ? "var(--system-green)" : "var(--text-tertiary)" }}>
                            {c.visible ? "Active" : "Hidden"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Native Course Cards */}
          <div className="mobile-only mobile-course-list">
            {displayedCourses.map((c) => {
              const isItemSaving = savingId === c.id;
              return (
                <div key={c.id} className="mobile-course-card">
                  <div className="mobile-course-header">
                    <div style={{ flex: 1, paddingRight: "0.75rem" }}>
                      <div className="mobile-course-title" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                        <span className="course-dot" style={{ backgroundColor: c.color, flexShrink: 0 }} />
                        <span>{cleanCourseName(c.name)}</span>
                      </div>
                      <div className="mobile-course-meta">
                        <span className="pill pill-neutral" style={{ fontSize: "0.7rem", padding: "0.15rem 0.45rem" }}>
                          {c.term || "Current Term"}
                        </span>
                        <span style={{ fontSize: "0.75rem", fontWeight: 500, color: isItemSaving ? "var(--accent-color)" : c.visible ? "var(--system-green)" : "var(--text-tertiary)" }}>
                          {isItemSaving ? "Saving..." : c.visible ? "Active" : "Hidden"}
                        </span>
                      </div>
                    </div>

                    <label className="mobile-toggle-switch" title={c.visible ? "Hide course" : "Show course"}>
                      <input
                        type="checkbox"
                        checked={c.visible}
                        onChange={(e) => handleCourseChange(c.id, { visible: e.target.checked })}
                      />
                      <span className="mobile-toggle-slider" />
                    </label>
                  </div>

                  {/* Nickname & Color Picker */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginTop: "0.45rem" }}>
                    <input
                      type="text"
                      value={c.nickname}
                      maxLength={32}
                      placeholder="Alias singkat (mis. DDP 1, PSD)"
                      onChange={(e) => handleCourseChange(c.id, { nickname: e.target.value }, false)}
                      onBlur={(e) => handleCourseChange(c.id, { nickname: e.target.value }, true)}
                      style={{ padding: "0.35rem 0.65rem" }}
                    />
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {COURSE_COLOR_PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => handleCourseChange(c.id, { color: hex })}
                            style={{
                              width: "22px",
                              height: "22px",
                              borderRadius: "50%",
                              backgroundColor: hex,
                              border: c.color === hex ? "2px solid var(--text-primary)" : "2px solid transparent",
                              padding: 0,
                              minHeight: "22px",
                            }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCourseChange(c.id, { muted: !c.muted })}
                        className={`btn-chip ${c.muted ? "" : "active-blue"}`}
                      >
                        {c.muted ? "🔕 Muted" : "🔔 Notif On"}
                      </button>
                    </div>
                  </div>

                  <div className="mobile-course-controls">
                    <span style={{ fontSize: "0.78rem", color: "var(--text-secondary)", fontWeight: 500 }}>
                      Priority:
                    </span>
                    <div className="mobile-priority-pills">
                      {(["low", "normal", "high"] as const).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => handleCourseChange(c.id, { priority: level })}
                          className={`mobile-priority-btn ${c.priority === level ? "active" : ""}`}
                        >
                          {level.charAt(0).toUpperCase() + level.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
