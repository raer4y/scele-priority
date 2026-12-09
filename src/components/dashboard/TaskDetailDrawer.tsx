"use client";

import { useState, useEffect } from "react";
import { DashboardTaskItem, SubtaskItem } from "./types";
import { formatDeadline, formatRelativeCountdown, formatDeadlineShift } from "@/lib/format-date";

interface TaskDetailDrawerProps {
  task: DashboardTaskItem | null;
  timezone: string;
  onClose: () => void;
  onAction: (taskId: string, action: string, extra?: Record<string, any>) => Promise<void>;
  onRefreshSingle: (taskId: string) => Promise<void>;
  onOpenExternal: (task: DashboardTaskItem) => void;
  refreshingId: string | null;
}

export default function TaskDetailDrawer({
  task,
  timezone,
  onClose,
  onAction,
  onRefreshSingle,
  onOpenExternal,
  refreshingId,
}: TaskDetailDrawerProps) {
  const [notes, setNotes] = useState("");
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [subtasks, setSubtasks] = useState<SubtaskItem[]>([]);
  const [newSubtaskText, setNewSubtaskText] = useState("");

  const taskId = task?.id;
  const taskNotes = task?.notes || "";
  const taskSubtasks = task?.subtasks;

  useEffect(() => {
    if (taskId) {
      setNotes(taskNotes);
      setSubtasks(Array.isArray(taskSubtasks) ? taskSubtasks : []);
      setNewSubtaskText("");
      setNotesSaved(false);
    }
  }, [taskId, taskNotes, taskSubtasks]);

  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [task, onClose]);

  if (!task) return null;

  const countdown = formatRelativeCountdown(task.dueAt);
  const shift = formatDeadlineShift(task.previousDueAt, task.dueAt, task.dueChangedAt);
  const isRefreshing = refreshingId === task.id;
  const canRefreshFromScele =
    task.type !== "custom" && (task.moodleRef.startsWith("assign:") || task.moodleRef.startsWith("quiz:"));

  async function saveNotes() {
    if (!task) return;
    setNotesSaving(true);
    await onAction(task.id, "notes", { notes });
    setNotesSaving(false);
    setNotesSaved(true);
    setTimeout(() => setNotesSaved(false), 1800);
  }

  async function persistSubtasks(next: SubtaskItem[]) {
    if (!task) return;
    setSubtasks(next);
    await onAction(task.id, "subtasks", { subtasks: next });
  }

  function handleAddSubtask(e: React.FormEvent) {
    e.preventDefault();
    const text = newSubtaskText.trim();
    if (!text) return;
    const next: SubtaskItem[] = [
      ...subtasks,
      { id: Math.random().toString(36).slice(2, 10), text, done: false },
    ];
    setNewSubtaskText("");
    persistSubtasks(next);
  }

  function handleToggleSubtask(id: string) {
    persistSubtasks(subtasks.map((s) => (s.id === id ? { ...s, done: !s.done } : s)));
  }

  function handleDeleteSubtask(id: string) {
    persistSubtasks(subtasks.filter((s) => s.id !== id));
  }

  const completedSubtasks = subtasks.filter((s) => s.done).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={task.title}
      className="drawer-backdrop"
      onClick={onClose}
    >
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="drawer-header">
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
            <span
              className="course-dot"
              style={{ backgroundColor: task.courseColor }}
            />
            {task.courseUrl ? (
              <a
                href={task.courseUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-secondary)" }}
              >
                {task.courseDisplayName} ↗
              </a>
            ) : (
              <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--text-secondary)" }}>
                {task.courseDisplayName}
              </span>
            )}
            {task.type === "quiz" && (
              <span className="pill pill-purple">
                Quiz{task.timeLimitMinutes ? ` · ${task.timeLimitMinutes}m` : ""}
              </span>
            )}
            {task.type === "custom" && <span className="pill pill-neutral">Custom</span>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost"
            style={{ fontSize: "1.1rem", padding: "0.25rem 0.55rem", lineHeight: 1 }}
            aria-label="Close details"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="drawer-body">
          <h2 style={{ margin: "0 0 0.75rem 0", fontSize: "1.3rem", lineHeight: 1.3 }}>
            {task.title}
          </h2>

          {/* Primary Action Bar */}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1.25rem" }}>
            {task.externalUrl && task.externalUrl.includes("/mod/assign/view.php") && !task.submitted && (
              <a
                href={`${task.externalUrl}${task.externalUrl.includes("?") ? "&" : "?"}action=editsubmission`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onOpenExternal(task)}
                className="btn btn-primary"
                style={{ fontSize: "0.85rem", padding: "0.45rem 0.9rem", textDecoration: "none" }}
              >
                Upload / Submit di SCELE ↗
              </a>
            )}
            {task.externalUrl && (
              <a
                href={task.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onOpenExternal(task)}
                className={
                  task.externalUrl.includes("/mod/assign/view.php") && !task.submitted
                    ? "btn btn-secondary"
                    : "btn btn-primary"
                }
                style={{ fontSize: "0.85rem", padding: "0.45rem 0.9rem", textDecoration: "none" }}
              >
                {task.type === "custom"
                  ? "Buka Link ↗"
                  : task.externalUrl.includes("/mod/")
                  ? "Buka Halaman Tugas ↗"
                  : "Buka Course di SCELE ↗"}
              </a>
            )}
            {canRefreshFromScele && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => onRefreshSingle(task.id)}
                className="btn btn-secondary"
                style={{ fontSize: "0.85rem", padding: "0.45rem 0.85rem" }}
              >
                {isRefreshing ? "Mengecek..." : "↻ Cek Status Submit"}
              </button>
            )}
          </div>

          {/* Deadlines Card */}
          <div className="drawer-section">
            <div className="drawer-meta-grid">
              <div>
                <span className="drawer-label">Deadline</span>
                <div style={{ fontWeight: 600, fontSize: "0.92rem", display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                  <span>{formatDeadline(task.dueAt, timezone)}</span>
                  {countdown && (
                    <span className={`pill pill-${countdown.tone === "red" ? "red" : countdown.tone === "orange" ? "orange" : "neutral"}`}>
                      {countdown.label}
                    </span>
                  )}
                </div>
                {shift && (
                  <div style={{ marginTop: "0.35rem" }}>
                    <span className={`pill ${shift.extended ? "pill-green" : "pill-red"}`}>
                      {shift.label}
                    </span>
                  </div>
                )}
              </div>

              {task.cutoffAt && (
                <div>
                  <span className="drawer-label">Hard Cut-off (Batas Telat)</span>
                  <div style={{ fontWeight: 500, fontSize: "0.88rem", color: "var(--text-secondary)" }}>
                    {formatDeadline(task.cutoffAt, timezone)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Status & Effort Controls */}
          <div className="drawer-section">
            <span className="drawer-label" style={{ marginBottom: "0.5rem" }}>Status & Effort</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => onAction(task.id, "in_progress")}
                  className={`btn-chip ${task.inProgress ? "active-blue" : ""}`}
                >
                  <span className="status-dot" style={{ background: task.inProgress ? "var(--accent-color)" : "var(--text-tertiary)" }} />
                  {task.inProgress ? "In Progress" : "Start Working"}
                </button>
                <button
                  type="button"
                  onClick={() => onAction(task.id, "pin")}
                  className={`btn-chip ${task.pinned ? "active-blue" : ""}`}
                >
                  {task.pinned ? "★ Pinned" : "☆ Pin"}
                </button>
              </div>

              <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>Effort:</span>
                <div className="segmented-control">
                  {(["S", "M", "L", "XL"] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => onAction(task.id, "effort", { effort: level })}
                      className={`segmented-btn ${task.effort === level ? "active" : ""}`}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Instructions / Description */}
          {task.description && (
            <div className="drawer-section">
              <span className="drawer-label">Instruksi dari SCELE</span>
              <div
                style={{
                  fontSize: "0.875rem",
                  lineHeight: 1.55,
                  color: "var(--text-primary)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  maxHeight: "14rem",
                  overflowY: "auto",
                  padding: "0.65rem 0.75rem",
                  background: "var(--surface-tertiary)",
                  borderRadius: "var(--radius-sm)",
                }}
              >
                {task.description}
              </div>
            </div>
          )}

          {/* Attachments */}
          {task.attachments && task.attachments.length > 0 && (
            <div className="drawer-section">
              <span className="drawer-label">Lampiran Soal</span>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                {task.attachments.map((att, idx) => (
                  <a
                    key={idx}
                    href={att.fileurl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="attachment-row"
                  >
                    <span>📎 {att.filename}</span>
                    <span className="muted" style={{ fontSize: "0.75rem" }}>
                      {att.filesize ? `${Math.max(1, Math.round(att.filesize / 1024))} KB` : "Download"} ↗
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Personal Sub-checklist */}
          <div className="drawer-section">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.45rem" }}>
              <span className="drawer-label" style={{ margin: 0 }}>
                Checklist Pribadi {subtasks.length > 0 ? `(${completedSubtasks}/${subtasks.length})` : ""}
              </span>
            </div>

            {subtasks.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", marginBottom: "0.6rem" }}>
                {subtasks.map((st) => (
                  <div
                    key={st.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      padding: "0.4rem 0.6rem",
                      background: "var(--surface-tertiary)",
                      borderRadius: "var(--radius-xs)",
                    }}
                  >
                    <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", margin: 0, cursor: "pointer", flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={st.done}
                        onChange={() => handleToggleSubtask(st.id)}
                        style={{ width: "1rem", height: "1rem" }}
                      />
                      <span
                        style={{
                          fontSize: "0.875rem",
                          textDecoration: st.done ? "line-through" : "none",
                          color: st.done ? "var(--text-tertiary)" : "var(--text-primary)",
                        }}
                      >
                        {st.text}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleDeleteSubtask(st.id)}
                      className="btn-ghost"
                      style={{ fontSize: "0.75rem", padding: "0.15rem 0.4rem", color: "var(--text-tertiary)" }}
                      aria-label="Remove item"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddSubtask} style={{ display: "flex", gap: "0.4rem" }}>
              <input
                type="text"
                value={newSubtaskText}
                onChange={(e) => setNewSubtaskText(e.target.value)}
                placeholder="Tambah sub-tugas (mis. Baca spek, bikin laporan)..."
                style={{ flex: 1, fontSize: "0.875rem", padding: "0.45rem 0.7rem" }}
              />
              <button type="submit" className="btn-secondary" style={{ fontSize: "0.82rem", padding: "0.45rem 0.75rem" }}>
                + Tambah
              </button>
            </form>
          </div>

          {/* Personal Notes */}
          <div className="drawer-section">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
              <span className="drawer-label" style={{ margin: 0 }}>Catatan Pribadi</span>
              <span style={{ fontSize: "0.75rem", color: notesSaved ? "var(--system-green)" : "var(--text-tertiary)" }}>
                {notesSaving ? "Menyimpan..." : notesSaved ? "Tersimpan ✓" : "Auto-save saat selesai ketik"}
              </span>
            </div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={saveNotes}
              rows={3}
              placeholder="Tulis catatan kecil, link Google Docs, nama partner kelompok, dll..."
              style={{ width: "100%", fontSize: "0.875rem", padding: "0.6rem 0.75rem", resize: "vertical" }}
            />
          </div>

          {/* Snooze & Archive Footer Controls */}
          <div className="drawer-section" style={{ borderBottom: "none", paddingBottom: 0 }}>
            <span className="drawer-label" style={{ marginBottom: "0.5rem" }}>Aksi Cepat</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
              {task.snoozedUntil ? (
                <button
                  type="button"
                  onClick={() => {
                    onAction(task.id, "unsnooze");
                    onClose();
                  }}
                  className="btn-secondary"
                  style={{ fontSize: "0.82rem" }}
                >
                  Unsnooze sekarang
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onAction(task.id, "snooze", { hours: 6 });
                      onClose();
                    }}
                    className="btn-secondary"
                    style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}
                  >
                    Snooze 6j
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onAction(task.id, "snooze", { days: 1 });
                      onClose();
                    }}
                    className="btn-secondary"
                    style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}
                  >
                    Snooze Besok
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onAction(task.id, "snooze", { days: 3 });
                      onClose();
                    }}
                    className="btn-secondary"
                    style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}
                  >
                    Snooze 3h
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  onAction(task.id, "archive");
                  onClose();
                }}
                className="btn-secondary"
                style={{ fontSize: "0.8rem", padding: "0.35rem 0.75rem", color: "var(--system-green)" }}
              >
                ✓ Tandai Selesai / Arsip
              </button>
              {task.type === "custom" && (
                <button
                  type="button"
                  onClick={() => {
                    onAction(task.id, "delete");
                    onClose();
                  }}
                  className="btn-danger"
                  style={{ fontSize: "0.8rem", padding: "0.35rem 0.75rem" }}
                >
                  Hapus Tugas
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
