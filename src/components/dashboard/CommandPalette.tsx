"use client";

import { useState, useEffect, useMemo } from "react";
import { DashboardTaskItem, DashboardMaterial, DashboardAnnouncement } from "./types";
import { formatDeadline } from "@/lib/format-date";

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: DashboardTaskItem[];
  materials: DashboardMaterial[];
  announcements: DashboardAnnouncement[];
  timezone: string;
  onSelectTask: (task: DashboardTaskItem) => void;
  onTriggerSync: () => void;
  onOpenAddTask: () => void;
}

export default function CommandPalette({
  isOpen,
  onClose,
  tasks,
  materials,
  announcements,
  timezone,
  onSelectTask,
  onTriggerSync,
  onOpenAddTask,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"all" | "tasks" | "materials" | "announcements">("all");

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setTab("all");
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const q = query.trim().toLowerCase();

  const matchedTasks = useMemo(() => {
    if (!q) return tasks.slice(0, 6);
    return tasks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.courseDisplayName.toLowerCase().includes(q) ||
          (t.notes && t.notes.toLowerCase().includes(q))
      )
      .slice(0, 12);
  }, [tasks, q]);

  const matchedMaterials = useMemo(() => {
    if (!q) return materials.slice(0, 6);
    return materials
      .filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.courseDisplayName.toLowerCase().includes(q) ||
          (m.sectionName && m.sectionName.toLowerCase().includes(q))
      )
      .slice(0, 15);
  }, [materials, q]);

  const matchedAnnouncements = useMemo(() => {
    if (!q) return announcements.slice(0, 4);
    return announcements
      .filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.courseDisplayName.toLowerCase().includes(q) ||
          (a.message && a.message.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [announcements, q]);

  if (!isOpen) return null;

  return (
    <div role="dialog" aria-modal="true" className="modal-overlay" onClick={onClose} style={{ alignItems: "flex-start", paddingTop: "10vh" }}>
      <div
        className="card cmd-palette"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "100%", maxWidth: "38rem", padding: 0, overflow: "hidden", margin: 0 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", padding: "0.85rem 1rem", borderBottom: "1px solid var(--border-light)" }}>
          <span style={{ color: "var(--text-tertiary)", fontSize: "1rem" }}>⌘</span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari tugas, slide/PDF materi kuliah, atau pengumuman..."
            autoFocus
            style={{
              border: "none",
              background: "transparent",
              boxShadow: "none",
              flex: 1,
              padding: "0.2rem 0",
              fontSize: "0.95rem",
              minHeight: "auto",
            }}
          />
          <button type="button" onClick={onClose} className="btn-ghost" style={{ fontSize: "0.75rem", padding: "0.2rem 0.5rem" }}>
            ESC
          </button>
        </div>

        {/* Filter Pills */}
        <div style={{ display: "flex", gap: "0.35rem", padding: "0.55rem 1rem", borderBottom: "1px solid var(--border-subtle)", flexWrap: "wrap" }}>
          {(
            [
              ["all", "Semua"],
              ["tasks", `Tugas (${matchedTasks.length})`],
              ["materials", `Materi & Slide (${matchedMaterials.length})`],
              ["announcements", `Pengumuman (${matchedAnnouncements.length})`],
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

        <div style={{ maxHeight: "55dvh", overflowY: "auto", padding: "0.65rem" }}>
          {/* Quick Actions when query empty */}
          {!q && tab === "all" && (
            <div style={{ marginBottom: "0.75rem" }}>
              <div className="cmd-section-title">Aksi Cepat</div>
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", padding: "0 0.35rem" }}>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAddTask();
                  }}
                  className="btn-secondary"
                  style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}
                >
                  + Tambah Tugas Manual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onTriggerSync();
                  }}
                  className="btn-secondary"
                  style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}
                >
                  ↻ Sync SCELE Sekarang
                </button>
              </div>
            </div>
          )}

          {/* Tasks */}
          {(tab === "all" || tab === "tasks") && matchedTasks.length > 0 && (
            <div style={{ marginBottom: "0.75rem" }}>
              <div className="cmd-section-title">Tugas</div>
              {matchedTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="cmd-item"
                  onClick={() => {
                    onClose();
                    onSelectTask(t);
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0, flex: 1 }}>
                    <span className="course-dot" style={{ backgroundColor: t.courseColor }} />
                    <div style={{ minWidth: 0, textAlign: "left" }}>
                      <div style={{ fontWeight: 600, fontSize: "0.88rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {t.title}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                        {t.courseDisplayName} · {formatDeadline(t.dueAt, timezone)}
                      </div>
                    </div>
                  </div>
                  <span className="pill pill-neutral" style={{ fontSize: "0.7rem" }}>Detail →</span>
                </button>
              ))}
            </div>
          )}

          {/* Course Materials */}
          {(tab === "all" || tab === "materials") && matchedMaterials.length > 0 && (
            <div style={{ marginBottom: "0.75rem" }}>
              <div className="cmd-section-title">Materi & Slide Kuliah</div>
              {matchedMaterials.map((m) => (
                <a
                  key={m.id}
                  href={m.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cmd-item"
                  style={{ textDecoration: "none", color: "inherit" }}
                  onClick={onClose}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0, flex: 1 }}>
                    <span className="course-dot" style={{ backgroundColor: m.courseColor }} />
                    <div style={{ minWidth: 0, textAlign: "left" }}>
                      <div style={{ fontWeight: 500, fontSize: "0.88rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {m.modname === "resource" ? "📄 " : m.modname === "folder" ? "📁 " : "🔗 "}
                        {m.title}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                        {m.courseDisplayName}{m.sectionName ? ` · ${m.sectionName}` : ""}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: "0.75rem", color: "var(--accent-color)" }}>Buka ↗</span>
                </a>
              ))}
            </div>
          )}

          {/* Announcements */}
          {(tab === "all" || tab === "announcements") && matchedAnnouncements.length > 0 && (
            <div>
              <div className="cmd-section-title">Pengumuman Dosen</div>
              {matchedAnnouncements.map((a) => (
                <a
                  key={a.id}
                  href={a.url || "#announcements"}
                  target={a.url ? "_blank" : undefined}
                  rel={a.url ? "noopener noreferrer" : undefined}
                  className="cmd-item"
                  style={{ textDecoration: "none", color: "inherit" }}
                  onClick={onClose}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0, flex: 1 }}>
                    <span className="course-dot" style={{ backgroundColor: a.courseColor }} />
                    <div style={{ minWidth: 0, textAlign: "left" }}>
                      <div style={{ fontWeight: 500, fontSize: "0.88rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        📢 {a.title}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                        {a.courseDisplayName}{a.author ? ` · ${a.author}` : ""}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: "0.75rem", color: "var(--accent-color)" }}>Buka ↗</span>
                </a>
              ))}
            </div>
          )}

          {matchedTasks.length === 0 && matchedMaterials.length === 0 && matchedAnnouncements.length === 0 && (
            <div style={{ padding: "2rem 1rem", textAlign: "center", color: "var(--text-secondary)", fontSize: "0.88rem" }}>
              Tidak ditemukan hasil untuk &ldquo;{query}&rdquo;.
              {materials.length === 0 && " (Klik Sync SCELE dulu untuk mengindeks materi & pengumuman.)"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
