"use client";

import { useState, useEffect } from "react";
import { DashboardCourse } from "./types";

interface AddTaskModalProps {
  isOpen: boolean;
  courses: DashboardCourse[];
  onClose: () => void;
  onCreated: () => void;
}

export default function AddTaskModal({ isOpen, courses, onClose, onCreated }: AddTaskModalProps) {
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("23:55");
  const [effort, setEffort] = useState<"S" | "M" | "L" | "XL">("M");
  const [externalUrl, setExternalUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Judul tugas nggak boleh kosong.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      let dueAtIso: string | undefined;
      if (dueDate) {
        const localIso = `${dueDate}T${dueTime || "23:55"}:00`;
        const parsed = new Date(localIso);
        if (!isNaN(parsed.getTime())) {
          dueAtIso = parsed.toISOString();
        }
      }

      const res = await fetch("/api/tasks/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          courseId: courseId || undefined,
          dueAt: dueAtIso,
          effort,
          externalUrl: externalUrl.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal menyimpan tugas.");
      }

      // Reset form
      setTitle("");
      setCourseId("");
      setDueDate("");
      setDueTime("23:55");
      setEffort("M");
      setExternalUrl("");
      setNotes("");
      onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message || "Gagal menyimpan tugas.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" className="modal-overlay" onClick={onClose}>
      <div className="card modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "30rem", width: "100%", margin: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Tambah Tugas Manual</h2>
            <p className="muted" style={{ margin: "0.2rem 0 0 0", fontSize: "0.82rem" }}>
              Untuk deadline di luar SCELE (WA, UTS/UAS, Lab, proyek kelompok). Otomatis masuk kalender & pengingat push.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost" aria-label="Close" style={{ fontSize: "1.1rem" }}>
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="custom-title">Judul Tugas *</label>
            <input
              id="custom-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="mis. Presentasi Kelompok, UTS Kalkulus"
              required
              autoFocus
            />
          </div>

          <div className="form-group">
            <label htmlFor="custom-course">Mata Kuliah (opsional)</label>
            <select id="custom-course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Personal / Tanpa Matkul</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div className="form-group">
              <label htmlFor="custom-date">Tanggal Deadline</label>
              <input
                id="custom-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="custom-time">Jam</label>
              <input
                id="custom-time"
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label>Effort</label>
            <div className="segmented-control" style={{ width: "fit-content" }}>
              {(["S", "M", "L", "XL"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setEffort(lvl)}
                  className={`segmented-btn ${effort === lvl ? "active" : ""}`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="custom-url">Link Referensi (opsional)</label>
            <input
              id="custom-url"
              type="text"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="https://docs.google.com/..."
            />
          </div>

          <div className="form-group">
            <label htmlFor="custom-notes">Catatan (opsional)</label>
            <textarea
              id="custom-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detail singkat atau pengingat..."
            />
          </div>

          {error && <p className="error" style={{ marginBottom: "0.75rem" }}>{error}</p>}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1rem" }}>
            <button type="button" onClick={onClose} className="btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? "Menyimpan..." : "Simpan Tugas"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
