"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CalendarModal from "@/components/CalendarModal";
import { formatDeadline, formatShortDate, formatRelativeCountdown } from "@/lib/format-date";

export interface SibangkuConnectionSummary {
  ssoUsername: string;
  studentName: string | null;
  studentNpm: string | null;
  status: string;
  hasSavedCredentials: boolean;
  lastSyncedAt: string | null;
  lastSyncResult: string | null;
}

export interface ExamViewItem {
  id: string;
  sourceRef: string;
  courseName: string;
  examType: string;
  dateLabel: string | null;
  timeLabel: string | null;
  startAt: string | null;
  endAt: string | null;
  room: string | null;
  building: string | null;
  seat: string | null;
  seatMapUrl: string | null;
  notes: string | null;
}

interface ExamsClientProps {
  initialConnection: SibangkuConnectionSummary | null;
  initialExams: ExamViewItem[];
  timezone: string;
  feedUrl: string | null;
}

function toGCalUtc(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function buildGoogleCalendarExamUrl(ex: ExamViewItem): string | null {
  if (!ex.startAt) return null;
  const startMs = new Date(ex.startAt).getTime();
  if (isNaN(startMs)) return null;
  const endIso = ex.endAt && !isNaN(new Date(ex.endAt).getTime())
    ? ex.endAt
    : new Date(startMs + 2 * 60 * 60 * 1000).toISOString();

  const locParts = [
    ex.room ? `Ruang ${ex.room}` : null,
    ex.building || null,
    ex.seat ? `Kursi ${ex.seat}` : null,
  ].filter(Boolean);

  const detailsParts = [
    `Ujian: ${ex.examType} ${ex.courseName}`,
    ex.room ? `Ruangan: ${ex.room}${ex.building ? ` (${ex.building})` : ""}` : null,
    ex.seat ? `Nomor Kursi: ${ex.seat}` : null,
    ex.notes ? `Catatan: ${ex.notes}` : null,
    ex.seatMapUrl ? `Peta Kursi: ${ex.seatMapUrl}` : null,
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `[${ex.examType}] ${ex.courseName}`,
    dates: `${toGCalUtc(ex.startAt)}/${toGCalUtc(endIso)}`,
    location: locParts.join(" · "),
    details: detailsParts.join("\n"),
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export default function ExamsClient({
  initialConnection,
  initialExams,
  timezone,
  feedUrl,
}: ExamsClientProps) {
  const router = useRouter();
  const [conn, setConn] = useState<SibangkuConnectionSummary | null>(initialConnection);
  const [examList, setExamList] = useState<ExamViewItem[]>(initialExams);

  useEffect(() => {
    setExamList(initialExams);
  }, [initialExams]);

  useEffect(() => {
    setConn(initialConnection);
  }, [initialConnection]);

  async function refreshExamList() {
    try {
      const res = await fetch("/api/exams", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.exams)) {
          setExamList(data.exams);
        }
      }
    } catch {
      // fall back to router.refresh()
    }
  }

  // SSO Connect form state
  const [showReconnectForm, setShowReconnectForm] = useState(!initialConnection || initialConnection.status === "needs_reauth");
  const [username, setUsername] = useState(initialConnection?.ssoUsername || "");
  const [password, setPassword] = useState("");
  const [saveCredentials, setSaveCredentials] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [purgeOnDisconnect, setPurgeOnDisconnect] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Manual exam modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [mCourse, setMCourse] = useState("");
  const [mType, setMType] = useState("UAS");
  const [mDate, setMDate] = useState("");
  const [mStart, setMStart] = useState("08:00");
  const [mEnd, setMEnd] = useState("10:00");
  const [mRoom, setMRoom] = useState("");
  const [mBuilding, setMBuilding] = useState("Gedung Baru");
  const [mSeat, setMSeat] = useState("");
  const [mNotes, setMNotes] = useState("");
  const [savingManual, setSavingManual] = useState(false);

  const nowMs = Date.now();
  const upcomingExams = examList.filter(
    (ex) => !ex.startAt || new Date(ex.endAt || ex.startAt).getTime() >= nowMs - 60 * 60 * 1000
  );
  const pastExams = examList.filter(
    (ex) => ex.startAt && new Date(ex.endAt || ex.startAt).getTime() < nowMs - 60 * 60 * 1000
  );

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setConnecting(true);
    setStatusMsg(null);

    try {
      const res = await fetch("/api/sibangku/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, saveCredentials }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal menghubungkan SIBANGKU.");
      }

      setPassword("");
      setShowReconnectForm(false);
      setConn({
        ssoUsername: username.trim().replace(/@(?:ui|cs\.ui|office\.ui|alumni\.ui)\.ac\.id$/i, ""),
        studentName: data.studentName || null,
        studentNpm: data.studentNpm || null,
        status: "connected",
        hasSavedCredentials: saveCredentials,
        lastSyncedAt: new Date().toISOString(),
        lastSyncResult: data.message,
      });
      setStatusMsg({ text: data.message || "Berhasil terhubung & sync SIBANGKU!", type: "success" });
      await refreshExamList();
      router.refresh();
    } catch (err: any) {
      setStatusMsg({ text: err.message || "Gagal login SSO UI.", type: "error" });
    } finally {
      setConnecting(false);
    }
  }

  async function handleSyncNow() {
    setSyncing(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/sibangku/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsReauth) {
          setShowReconnectForm(true);
          setConn((prev) => (prev ? { ...prev, status: "needs_reauth" } : null));
        }
        throw new Error(data.error || "Gagal sync SIBANGKU.");
      }
      setConn((prev) =>
        prev
          ? {
              ...prev,
              status: "connected",
              studentName: data.studentName || prev.studentName,
              studentNpm: data.studentNpm || prev.studentNpm,
              lastSyncedAt: new Date().toISOString(),
              lastSyncResult: data.message,
            }
          : null
      );
      setStatusMsg({ text: data.message || "Sync SIBANGKU selesai ✓", type: "success" });
      await refreshExamList();
      router.refresh();
    } catch (err: any) {
      setStatusMsg({ text: err.message || "Gagal sync SIBANGKU.", type: "error" });
    } finally {
      setSyncing(false);
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/sibangku/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purgeData: purgeOnDisconnect }),
      });
      if (!res.ok) throw new Error("Gagal memutus koneksi.");

      setConn(null);
      setShowReconnectForm(true);
      if (purgeOnDisconnect) {
        setExamList((prev) => prev.filter((x) => !x.sourceRef.startsWith("sibangku:")));
      }
      setStatusMsg({ text: "Koneksi SIBANGKU & kredensial SSO berhasil dihapus.", type: "success" });
      router.refresh();
    } catch (err: any) {
      setStatusMsg({ text: err.message || "Gagal memutus koneksi.", type: "error" });
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    if (!mCourse.trim()) return;
    setSavingManual(true);
    try {
      let startAtIso: string | undefined;
      let endAtIso: string | undefined;
      if (mDate) {
        const s = new Date(`${mDate}T${mStart || "08:00"}:00`);
        if (!isNaN(s.getTime())) startAtIso = s.toISOString();
        const end = new Date(`${mDate}T${mEnd || "10:00"}:00`);
        if (!isNaN(end.getTime())) endAtIso = end.toISOString();
      }
      const res = await fetch("/api/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseName: mCourse.trim(),
          examType: mType,
          startAt: startAtIso,
          endAt: endAtIso,
          room: mRoom.trim() || undefined,
          building: mBuilding.trim() || undefined,
          seat: mSeat.trim() || undefined,
          notes: mNotes.trim() || undefined,
        }),
      });
      if (res.ok) {
        setMCourse("");
        setMDate("");
        setMRoom("");
        setMSeat("");
        setMNotes("");
        setShowAddModal(false);
        await refreshExamList();
        router.refresh();
      }
    } finally {
      setSavingManual(false);
    }
  }

  async function handleDeleteExam(id: string) {
    setExamList((prev) => prev.filter((x) => x.id !== id));
    await fetch("/api/exams", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
  }

  const renderExamCard = (ex: ExamViewItem, isPast = false) => {
    const countdown = ex.startAt && !isPast ? formatRelativeCountdown(ex.startAt) : null;
    const isManual = ex.sourceRef.startsWith("manual:");

    return (
      <div
        key={ex.id}
        className="exam-card"
        style={{ opacity: isPast ? 0.65 : 1 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
            <span className="pill pill-purple">{ex.examType}</span>
            {isManual && <span className="pill pill-neutral">Manual</span>}
            {ex.building && <span className="pill pill-neutral">{ex.building}</span>}
          </div>
          {countdown && (
            <span
              className={`pill pill-${
                countdown.tone === "red"
                  ? "red"
                  : countdown.tone === "orange"
                  ? "orange"
                  : "neutral"
              }`}
            >
              {countdown.label}
            </span>
          )}
        </div>

        <h3 style={{ margin: "0.55rem 0 0.25rem 0", fontSize: "1.08rem", lineHeight: 1.3 }}>
          {ex.courseName}
        </h3>

        <div className="muted" style={{ fontSize: "0.84rem", marginBottom: "0.85rem" }}>
          {ex.startAt
            ? formatDeadline(ex.startAt, timezone)
            : [ex.dateLabel, ex.timeLabel].filter(Boolean).join(" · ") || "Waktu belum ditentukan"}
          {ex.endAt && ex.startAt && (
            <span> – {formatShortDate(ex.endAt, timezone).split(" ").pop()}</span>
          )}
        </div>

        {/* Highlighted Room & Seat Box */}
        <div className="exam-seat-box">
          <div>
            <span className="exam-seat-label">Ruangan</span>
            <strong className="exam-seat-value">{ex.room || "Cek SIBANGKU"}</strong>
          </div>
          <div className="exam-seat-divider" />
          <div>
            <span className="exam-seat-label">No. Kursi</span>
            <strong className="exam-seat-value" style={{ color: ex.seat ? "var(--accent-color)" : "var(--text-secondary)" }}>
              {ex.seat || "Belum keluar"}
            </strong>
          </div>
        </div>

        {ex.notes && (
          <p className="muted" style={{ margin: "0.65rem 0 0 0", fontSize: "0.8rem" }}>
            📝 {ex.notes}
          </p>
        )}

        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginTop: "0.9rem" }}>
          <a
            href={ex.seatMapUrl || "https://ujian.cs.ui.ac.id/jadwal/"}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
            style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem", textDecoration: "none", flex: 1, textAlign: "center" }}
          >
            {ex.seatMapUrl ? "Peta Kursi ↗" : "Buka SIBANGKU ↗"}
          </a>
          <a
            href="https://carlok.cs.ui.ac.id/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary"
            style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem", textDecoration: "none" }}
            title="Cari lokasi ruangan di CARLOK Fasilkom UI"
          >
            CARLOK ↗
          </a>
          {(() => {
            const gcalUrl = buildGoogleCalendarExamUrl(ex);
            if (!gcalUrl) return null;
            return (
              <a
                href={gcalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem", textDecoration: "none" }}
                title="Tambahkan ujian ini ke Google Calendar (lengkap dengan ruangan & nomor kursi)"
              >
                + GCal ↗
              </a>
            );
          })()}
          {isManual && (
            <button
              type="button"
              onClick={() => handleDeleteExam(ex.id)}
              className="btn-ghost"
              style={{ fontSize: "0.8rem", color: "var(--system-red)", padding: "0.3rem 0.55rem" }}
            >
              Hapus
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* Connection Card */}
      <div className="card" style={{ margin: 0 }}>
        {conn && !showReconnectForm ? (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "1.05rem" }}>SIBANGKU Terhubung</strong>
                  <span className={`pill ${conn.status === "connected" ? "pill-green" : "pill-red"}`}>
                    {conn.status === "connected" ? "Connected" : conn.status}
                  </span>
                </div>
                <p className="muted" style={{ margin: "0.35rem 0 0 0", fontSize: "0.84rem" }}>
                  SSO UI: <strong>{conn.ssoUsername}</strong>
                  {conn.studentName && <> · <strong>{conn.studentName}</strong></>}
                  {conn.studentNpm && <> · NPM: <strong>{conn.studentNpm}</strong></>}
                  {conn.lastSyncedAt && <> · Last sync: <strong>{formatShortDate(conn.lastSyncedAt, timezone)}</strong></>}
                </p>
                {conn.lastSyncResult && (
                  <p className="muted" style={{ margin: "0.2rem 0 0 0", fontSize: "0.8rem" }}>
                    Status: {conn.lastSyncResult}
                  </p>
                )}
              </div>

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  onClick={handleSyncNow}
                  disabled={syncing}
                  className="btn-primary"
                  style={{ fontSize: "0.85rem", padding: "0.45rem 0.9rem" }}
                >
                  {syncing ? "Syncing..." : "↻ Sync SIBANGKU"}
                </button>
                <CalendarModal feedUrl={feedUrl} defaultScope="exams" buttonLabel="Sync ke Kalender" />
                <a
                  href="/api/exams/ics"
                  className="btn-secondary"
                  style={{ fontSize: "0.85rem", padding: "0.45rem 0.75rem", textDecoration: "none" }}
                  title="Download file jadwal ujian (.ics) untuk langsung masuk Apple/Google Calendar"
                >
                  ⬇ .ics
                </a>
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="btn-secondary"
                  style={{ fontSize: "0.85rem", padding: "0.45rem 0.85rem" }}
                >
                  + Tambah Manual
                </button>
                <button
                  type="button"
                  onClick={() => setShowReconnectForm(true)}
                  className="btn-ghost"
                  style={{ fontSize: "0.82rem" }}
                >
                  Ganti Akun
                </button>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem", marginTop: "1rem", paddingTop: "0.85rem", borderTop: "1px solid var(--border-subtle)" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", margin: 0, fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={purgeOnDisconnect}
                  onChange={(e) => setPurgeOnDisconnect(e.target.checked)}
                />
                <span>Hapus juga data jadwal ujian SIBANGKU saat putuskan koneksi</span>
              </label>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="btn-ghost"
                style={{ fontSize: "0.82rem", color: "var(--system-red)" }}
              >
                {disconnecting ? "Memutus..." : "Putuskan Koneksi"}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", marginBottom: "0.75rem" }}>
              <div>
                <h2 style={{ margin: "0 0 0.25rem 0", fontSize: "1.15rem" }}>Hubungkan Akun SSO UI ke SIBANGKU</h2>
                <p className="muted" style={{ margin: 0, fontSize: "0.85rem", lineHeight: 1.5 }}>
                  Server akan login ke <a href="https://ujian.cs.ui.ac.id/" target="_blank" rel="noopener noreferrer">ujian.cs.ui.ac.id</a> lewat SSO UI CAS resmi lalu menyinkronkan jadwal ujian &amp; nomor bangku kamu secara otomatis.
                </p>
              </div>
              {conn && (
                <button type="button" onClick={() => setShowReconnectForm(false)} className="btn-ghost">
                  Batal
                </button>
              )}
            </div>

            <form onSubmit={handleConnect} style={{ maxWidth: "28rem" }}>
              <div className="form-group">
                <label htmlFor="sso-user">Username SSO UI</label>
                <input
                  id="sso-user"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="mis. budi.santoso (tanpa @ui.ac.id)"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>

              <div className="form-group">
                <label htmlFor="sso-pass">Password SSO UI</label>
                <input
                  id="sso-pass"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password SSO UI kamu"
                  autoComplete="current-password"
                />
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.55rem",
                  marginBottom: "1rem",
                  cursor: "pointer",
                  fontSize: "0.83rem",
                  color: "var(--text-secondary)",
                }}
              >
                <input
                  type="checkbox"
                  checked={saveCredentials}
                  onChange={(e) => setSaveCredentials(e.target.checked)}
                  style={{ width: "1rem", height: "1rem", marginTop: "2px" }}
                />
                <span>
                  Simpan kredensial terenkripsi (AES-256-GCM) supaya jadwal SIBANGKU bisa auto-sync harian tanpa perlu login ulang. Bisa dihapus 1 klik kapan saja.
                </span>
              </label>

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button type="submit" disabled={connecting} className="btn-primary">
                  {connecting ? "Sedang Login SSO & Sync..." : "Login SSO & Sync SIBANGKU"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="btn-secondary"
                >
                  + Tambah Manual
                </button>
              </div>
            </form>
          </div>
        )}

        {statusMsg && (
          <p className={statusMsg.type === "success" ? "success" : "error"} style={{ margin: "0.9rem 0 0 0", fontSize: "0.86rem" }}>
            {statusMsg.text}
          </p>
        )}
      </div>

      {/* Upcoming Exams Grid */}
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem", marginBottom: "0.75rem" }}>
          <h2 style={{ margin: 0 }}>Jadwal Ujian Mendatang ({upcomingExams.length})</h2>
          {examList.length > 0 && (!conn || showReconnectForm) && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <CalendarModal feedUrl={feedUrl} defaultScope="exams" buttonLabel="Sync ke Kalender" />
              <a
                href="/api/exams/ics"
                className="btn-secondary"
                style={{ fontSize: "0.84rem", padding: "0.4rem 0.75rem", textDecoration: "none" }}
              >
                ⬇ .ics
              </a>
            </div>
          )}
        </div>

        {upcomingExams.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              {conn
                ? "Belum ada jadwal ujian mendatang yang dirilis di SIBANGKU saat ini."
                : "Belum ada jadwal ujian. Hubungkan akun SIBANGKU di atas atau tambahkan jadwal ujian secara manual."}
            </p>
          </div>
        ) : (
          <div className="exam-card-grid">
            {upcomingExams.map((ex) => renderExamCard(ex, false))}
          </div>
        )}
      </div>

      {/* Past Exams */}
      {pastExams.length > 0 && (
        <div>
          <h2 style={{ marginBottom: "0.75rem" }}>Sudah Lewat ({pastExams.length})</h2>
          <div className="exam-card-grid">
            {pastExams.map((ex) => renderExamCard(ex, true))}
          </div>
        </div>
      )}

      {/* Add Manual Exam Modal */}
      {showAddModal && (
        <div role="dialog" aria-modal="true" className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="card modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "30rem", width: "100%", margin: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.2rem" }}>Tambah Jadwal Ujian Manual</h2>
              <button type="button" onClick={() => setShowAddModal(false)} className="btn-ghost">✕</button>
            </div>

            <form onSubmit={handleCreateManual}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.65rem" }}>
                <div className="form-group">
                  <label htmlFor="ex-course">Mata Kuliah *</label>
                  <input id="ex-course" type="text" required value={mCourse} onChange={(e) => setMCourse(e.target.value)} placeholder="mis. Kalkulus 1" />
                </div>
                <div className="form-group">
                  <label htmlFor="ex-type">Jenis</label>
                  <select id="ex-type" value={mType} onChange={(e) => setMType(e.target.value)}>
                    <option value="UTS">UTS</option>
                    <option value="UAS">UAS</option>
                    <option value="Kuis">Kuis</option>
                    <option value="Ujian">Ujian</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: "0.55rem" }}>
                <div className="form-group">
                  <label htmlFor="ex-date">Tanggal</label>
                  <input id="ex-date" type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="ex-start">Mulai</label>
                  <input id="ex-start" type="time" value={mStart} onChange={(e) => setMStart(e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="ex-end">Selesai</label>
                  <input id="ex-end" type="time" value={mEnd} onChange={(e) => setMEnd(e.target.value)} />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.55rem" }}>
                <div className="form-group">
                  <label htmlFor="ex-room">Ruangan</label>
                  <input id="ex-room" type="text" value={mRoom} onChange={(e) => setMRoom(e.target.value)} placeholder="mis. A3.53" />
                </div>
                <div className="form-group">
                  <label htmlFor="ex-seat">No. Kursi</label>
                  <input id="ex-seat" type="text" value={mSeat} onChange={(e) => setMSeat(e.target.value)} placeholder="mis. B-14" />
                </div>
                <div className="form-group">
                  <label htmlFor="ex-bldg">Gedung</label>
                  <input id="ex-bldg" type="text" value={mBuilding} onChange={(e) => setMBuilding(e.target.value)} placeholder="Gedung Baru" />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="ex-notes">Catatan (opsional)</label>
                <input id="ex-notes" type="text" value={mNotes} onChange={(e) => setMNotes(e.target.value)} placeholder="mis. Open book 1 lembar A4" />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1rem" }}>
                <button type="button" onClick={() => setShowAddModal(false)} className="btn-secondary">Batal</button>
                <button type="submit" disabled={savingManual} className="btn-primary">
                  {savingManual ? "Menyimpan..." : "Simpan Ujian"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
