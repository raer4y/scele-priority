"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { formatShortDate } from "@/lib/format-date";

function urlB64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface ConnectedDevice {
  id: string;
  endpoint: string;
  label: string;
  provider: string;
  createdAt: string;
  updatedAt: string;
}

interface PushPrefs {
  notifyNewTasks: boolean;
  notifyReminders: boolean;
  notifyDeadlineChanges: boolean;
  notifyNewGrades: boolean;
  notifyAnnouncements: boolean;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
}

interface PushDiagnostics {
  deviceCount: number;
  sceleStatus: string;
  lastSceleSync: string | null;
  sibangkuStatus: string;
  lastSibangkuSync: string | null;
  quietHoursActiveNow: boolean;
  upcomingTasksIn7d: number;
  upcomingExamsIn7d: number;
}

export default function PushNotificationManager() {
  const [isSupported, setIsSupported] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [checkingReminders, setCheckingReminders] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const [devices, setDevices] = useState<ConnectedDevice[]>([]);
  const [devicesLoaded, setDevicesLoaded] = useState(false);
  const [diagnostics, setDiagnostics] = useState<PushDiagnostics | null>(null);
  const autoResyncAttempted = useRef(false);
  const [prefs, setPrefs] = useState<PushPrefs>({
    notifyNewTasks: true,
    notifyReminders: true,
    notifyDeadlineChanges: true,
    notifyNewGrades: true,
    notifyAnnouncements: true,
    quietHoursEnabled: false,
    quietStart: "23:00",
    quietEnd: "07:00",
  });
  const [prefsStatus, setPrefsStatus] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch("/api/push/devices", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setDevices(data.devices || []);
        if (data.diagnostics) {
          setDiagnostics(data.diagnostics);
        }
        setDevicesLoaded(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadPrefs = useCallback(async () => {
    try {
      const res = await fetch("/api/push/preferences");
      if (res.ok) {
        const data = await res.json();
        if (data.preferences) {
          setPrefs((prev) => ({ ...prev, ...data.preferences }));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const supported = "serviceWorker" in navigator && "PushManager" in window;
    setIsSupported(supported);

    const ua = navigator.userAgent;
    const iOSCheck = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    setIsIOS(iOSCheck);

    const standaloneCheck =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    setIsStandalone(Boolean(standaloneCheck));

    loadDevices();
    loadPrefs();

    if (supported) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          reg.update().catch(() => {});
          return reg.pushManager.getSubscription();
        })
        .then((sub) => {
          setIsSubscribed(Boolean(sub));
          setCurrentEndpoint(sub?.endpoint || null);
        })
        .catch((err) => {
          console.error("ServiceWorker registration failed:", err);
        });
    }
  }, [loadDevices, loadPrefs]);

  // Auto-resync local browser push subscription if server expired/removed it
  useEffect(() => {
    if (!devicesLoaded || !currentEndpoint || autoResyncAttempted.current) return;
    const isRegisteredOnServer = devices.some((d) => d.endpoint === currentEndpoint);
    if (isRegisteredOnServer) return;

    autoResyncAttempted.current = true;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then(async (sub) => {
        if (!sub) return;
        const res = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: sub }),
        });
        if (res.ok) {
          await loadDevices();
        }
      })
      .catch(() => {});
  }, [devicesLoaded, currentEndpoint, devices, loadDevices]);

  async function handleToggleSubscription() {
    setLoading(true);
    setMessage(null);

    try {
      if (!isSupported) {
        throw new Error("Push notifications tidak didukung di browser ini.");
      }

      const reg = await navigator.serviceWorker.ready;

      if (isSubscribed) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe();
          await fetch("/api/push/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
        }
        setIsSubscribed(false);
        setCurrentEndpoint(null);
        setMessage({ text: "Push notifications dimatikan untuk device ini.", type: "success" });
        loadDevices();
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          throw new Error("Izin notifikasi ditolak. Aktifkan izin notifikasi di pengaturan browser/HP kamu.");
        }

        const res = await fetch("/api/push/public-key");
        const { publicKey } = await res.json();
        if (!publicKey) {
          throw new Error("Gagal mengambil VAPID key dari server.");
        }

        // Unsubscribe any stale subscription first to guarantee a fresh, valid key pair
        const existingSub = await reg.pushManager.getSubscription();
        if (existingSub) {
          await existingSub.unsubscribe().catch(() => {});
        }

        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8Array(publicKey),
        });

        const saveRes = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: sub }),
        });

        if (!saveRes.ok) {
          throw new Error("Gagal menyimpan perangkat di server.");
        }

        setIsSubscribed(true);
        setCurrentEndpoint(sub.endpoint);
        setMessage({
          text: "Siap! Push notifications aktif di device ini. Coba klik 'Kirim Test Notif' untuk memastikan.",
          type: "success",
        });
        loadDevices();
      }
    } catch (err: any) {
      console.error("Push subscription error:", err);
      setMessage({ text: err.message || "Gagal memperbarui pengaturan notifikasi.", type: "error" });
    } finally {
      setLoading(false);
    }
  }

  async function handleSendTest() {
    setTesting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Gagal mengirim test notification.");
      }

      setMessage({
        text: `Test notif terkirim ke ${data.sent} perangkat! Cek lock screen atau notification bar kamu.`,
        type: "success",
      });
      if (data.expiredRemoved > 0) loadDevices();
    } catch (err: any) {
      setMessage({ text: err.message || "Gagal mengirim test notification.", type: "error" });
    } finally {
      setTesting(false);
    }
  }

  async function handleCheckRemindersNow() {
    setCheckingReminders(true);
    setMessage(null);
    try {
      const res = await fetch("/api/push/check-now", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal mengecek reminder.");
      }
      setMessage({
        text: data.message || "Pengecekan reminder selesai.",
        type: "success",
      });
      loadDevices();
    } catch (err: any) {
      setMessage({ text: err.message || "Gagal mengecek reminder.", type: "error" });
    } finally {
      setCheckingReminders(false);
    }
  }

  async function handleRemoveDevice(id: string, endpoint: string) {
    try {
      const res = await fetch("/api/push/devices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        setDevices((prev) => prev.filter((d) => d.id !== id));
        if (endpoint === currentEndpoint && "serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.ready;
          const sub = await reg.pushManager.getSubscription();
          if (sub) await sub.unsubscribe().catch(() => {});
          setIsSubscribed(false);
          setCurrentEndpoint(null);
        }
      }
    } catch {
      // ignore
    }
  }

  async function updatePref(partial: Partial<PushPrefs>) {
    const next = { ...prefs, ...partial };
    setPrefs(next);
    setPrefsStatus("Menyimpan...");
    try {
      const res = await fetch("/api/push/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(partial),
      });
      setPrefsStatus(res.ok ? "Tersimpan ✓" : "Gagal menyimpan");
      setTimeout(() => setPrefsStatus(null), 1800);
    } catch {
      setPrefsStatus("Gagal menyimpan");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem", marginTop: "0.75rem" }}>
      {/* Main Push Toggle Card */}
      <div className="card" style={{ padding: "1.25rem", margin: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "0.75rem" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
              <strong style={{ fontSize: "1.05rem" }}>Background Push Notifications</strong>
              <span className={`pill ${isSubscribed ? "pill-green" : "pill-neutral"}`} style={{ fontSize: "0.75rem" }}>
                {isSubscribed ? "Aktif 🔔" : "Mati 🔕"}
              </span>
            </div>
            <p className="muted" style={{ margin: "0.35rem 0 0 0", fontSize: "0.85rem", lineHeight: 1.45 }}>
              Terima pengingat tugas, nilai baru, perubahan deadline, dan pengumuman dosen bahkan saat tab tertutup.
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            {(isSubscribed || devices.length > 0) && (
              <>
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={testing || checkingReminders || loading}
                  className="btn btn-secondary"
                  style={{ fontSize: "0.85rem", padding: "0.4rem 0.85rem", minHeight: "38px" }}
                >
                  {testing ? "Mengirim..." : "Kirim Test Notif 🔔"}
                </button>
                <button
                  type="button"
                  onClick={handleCheckRemindersNow}
                  disabled={checkingReminders || testing || loading}
                  className="btn btn-secondary"
                  style={{ fontSize: "0.85rem", padding: "0.4rem 0.85rem", minHeight: "38px" }}
                  title="Cek tugas H-7..H-1 & jadwal ujian sekarang lalu kirim notif ke device aktif"
                >
                  {checkingReminders ? "Mengecek..." : "Cek Reminder Sekarang"}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleToggleSubscription}
              disabled={loading || (!isSupported && !isIOS)}
              className={`btn ${isSubscribed ? "btn-danger" : "btn-primary"}`}
              style={{ fontSize: "0.85rem", padding: "0.4rem 1rem", minHeight: "38px" }}
            >
              {loading ? "Memproses..." : isSubscribed ? "Matikan di Device Ini" : "Aktifkan di Device Ini"}
            </button>
          </div>
        </div>

        {/* Live Push Health Diagnostics */}
        {diagnostics && (
          <div
            style={{
              marginTop: "0.75rem",
              padding: "0.7rem 0.9rem",
              background: "var(--surface-tertiary)",
              borderRadius: "var(--radius-sm)",
              fontSize: "0.81rem",
              display: "flex",
              flexDirection: "column",
              gap: "0.3rem",
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem 1rem", alignItems: "center" }}>
              <span>
                Device aktif: <strong>{diagnostics.deviceCount}</strong>
              </span>
              <span>
                Jadwal cron harian: <strong>09:00 WIB</strong>
              </span>
              <span>
                Tugas ≤7 hari: <strong>{diagnostics.upcomingTasksIn7d}</strong>
              </span>
              <span>
                Ujian ≤7 hari: <strong>{diagnostics.upcomingExamsIn7d}</strong>
              </span>
              {diagnostics.quietHoursActiveNow && (
                <span className="pill pill-orange" style={{ fontSize: "0.72rem" }}>
                  Jam hening sedang aktif
                </span>
              )}
            </div>
            {(diagnostics.sceleStatus === "needs_reauth" || diagnostics.sibangkuStatus === "needs_reauth") && (
              <div style={{ color: "var(--system-orange)", marginTop: "0.15rem" }}>
                ⚠️{" "}
                {diagnostics.sceleStatus === "needs_reauth" && "Token SCELE perlu disambungkan ulang di Settings. "}
                {diagnostics.sibangkuStatus === "needs_reauth" &&
                  "Sesi SIBANGKU butuh login ulang (apalagi setelah ganti password SSO UI) — perbarui di tab Exams agar auto-sync ujian lanjut."}
              </div>
            )}
          </div>
        )}

        {/* iOS Special Guidance Banner */}
        {isIOS && !isStandalone && (
          <div
            style={{
              background: "rgba(21, 101, 137, 0.12)",
              border: "1px solid rgba(104, 157, 182, 0.35)",
              borderRadius: "var(--radius-sm)",
              padding: "0.75rem 0.95rem",
              marginTop: "0.85rem",
              fontSize: "0.825rem",
              lineHeight: 1.5,
              color: "var(--text-primary)",
            }}
          >
            <strong>📱 Catatan iPhone / iPad:</strong> Safari iOS mewajibkan web app ditambahkan ke Home Screen untuk menerima background push.
            Tap tombol <strong>Share (⎋)</strong> di Safari → pilih <strong>&quot;Add to Home Screen&quot;</strong> (pastikan <em>Open as Web App</em> aktif), lalu buka dari Home Screen.
          </div>
        )}

        {!isSupported && !isIOS && (
          <p className="error" style={{ margin: "0.5rem 0 0 0", fontSize: "0.8rem" }}>
            Web push notifications belum didukung di browser ini. Coba Chrome, Edge, Firefox, atau Safari 16.4+.
          </p>
        )}

        {message && (
          <p className={message.type === "success" ? "success" : "error"} style={{ margin: "0.75rem 0 0 0", fontSize: "0.85rem" }}>
            {message.text}
          </p>
        )}
      </div>

      {/* Notification Preferences & Quiet Hours (#21) */}
      <div className="card" style={{ padding: "1.25rem", margin: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
          <strong style={{ fontSize: "0.95rem" }}>Preferensi Notifikasi &amp; Jam Hening</strong>
          {prefsStatus && (
            <span style={{ fontSize: "0.8rem", color: prefsStatus.includes("✓") ? "var(--system-green)" : "var(--text-secondary)" }}>
              {prefsStatus}
            </span>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.65rem", marginBottom: "1rem" }}>
          {(
            [
              ["notifyNewTasks", "Tugas / quiz baru di SCELE"],
              ["notifyReminders", "Pengingat tugas & belajar ujian (cicil H-7/H-3, H-1, & 2j sebelum)"],
              ["notifyDeadlineChanges", "Perubahan deadline (mundur/maju)"],
              ["notifyNewGrades", "Nilai baru keluar atau diupdate di SCELE Grades"],
              ["notifyAnnouncements", "Pengumuman baru dari dosen"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                margin: 0,
                cursor: "pointer",
                fontSize: "0.86rem",
                padding: "0.45rem 0.65rem",
                background: "var(--surface-tertiary)",
                borderRadius: "var(--radius-sm)",
              }}
            >
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={(e) => updatePref({ [key]: e.target.checked })}
                style={{ width: "1rem", height: "1rem" }}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        {/* Quiet Hours */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
            paddingTop: "0.85rem",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          <label style={{ display: "flex", alignItems: "center", gap: "0.55rem", margin: 0, cursor: "pointer", fontSize: "0.88rem" }}>
            <input
              type="checkbox"
              checked={prefs.quietHoursEnabled}
              onChange={(e) => updatePref({ quietHoursEnabled: e.target.checked })}
              style={{ width: "1.05rem", height: "1.05rem" }}
            />
            <span><strong>Quiet Hours (Jam Hening)</strong> — tunda notif saat jam tidur</span>
          </label>

          {prefs.quietHoursEnabled && (
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.85rem" }}>
              <input
                type="time"
                value={prefs.quietStart}
                onChange={(e) => updatePref({ quietStart: e.target.value })}
                style={{ width: "auto", padding: "0.3rem 0.5rem", minHeight: "34px" }}
              />
              <span className="muted">s/d</span>
              <input
                type="time"
                value={prefs.quietEnd}
                onChange={(e) => updatePref({ quietEnd: e.target.value })}
                style={{ width: "auto", padding: "0.3rem 0.5rem", minHeight: "34px" }}
              />
            </div>
          )}
        </div>
        <p className="muted" style={{ margin: "0.55rem 0 0 0", fontSize: "0.78rem" }}>
          Tip: Kamu juga bisa mute notifikasi per mata kuliah di halaman <strong>Courses</strong>.
        </p>
      </div>

      {/* Connected Push Devices Manager (#22) */}
      <div className="card" style={{ padding: "1.25rem", margin: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.65rem" }}>
          <strong style={{ fontSize: "0.95rem" }}>Perangkat Penerima Notif ({devices.length})</strong>
        </div>

        {devices.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
            Belum ada perangkat yang terdaftar. Aktifkan push di iPhone, iPad, atau browser laptop kamu.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {devices.map((dev) => {
              const isThisDevice = currentEndpoint === dev.endpoint;
              return (
                <div
                  key={dev.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                    padding: "0.6rem 0.8rem",
                    background: "var(--surface-tertiary)",
                    borderRadius: "var(--radius-sm)",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>{dev.label}</span>
                      {isThisDevice && <span className="pill pill-green" style={{ fontSize: "0.7rem" }}>Device ini</span>}
                      <span className="pill pill-neutral" style={{ fontSize: "0.7rem" }}>{dev.provider}</span>
                    </div>
                    <div className="muted" style={{ fontSize: "0.74rem", marginTop: "0.15rem" }}>
                      Terdaftar {formatShortDate(dev.updatedAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDevice(dev.id, dev.endpoint)}
                    className="btn-ghost"
                    style={{ fontSize: "0.78rem", color: "var(--system-red)", padding: "0.25rem 0.55rem" }}
                  >
                    Hapus
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
