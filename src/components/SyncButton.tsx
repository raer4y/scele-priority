"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SyncButton() {
  const router = useRouter();
  const [isSyncing, setIsSyncing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function handleSync() {
    if (isSyncing) return;
    setIsSyncing(true);
    setStatus("Syncing...");

    try {
      const res = await fetch("/api/scele/sync", {
        method: "POST",
        headers: { Accept: "application/json" },
      });

      if (res.ok) {
        setStatus("Synced ✓");
        router.refresh();
      } else {
        const data = await res.json().catch(() => null);
        setStatus(data?.error || "Sync failed");
      }
    } catch {
      setStatus("Sync failed");
    } finally {
      setIsSyncing(false);
      setTimeout(() => {
        setStatus(null);
      }, 3000);
    }
  }

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
      <button
        type="button"
        onClick={handleSync}
        disabled={isSyncing}
        className="btn-secondary"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.45rem",
          cursor: isSyncing ? "not-allowed" : "pointer",
          opacity: isSyncing ? 0.75 : 1,
          transition: "all 0.2s ease",
        }}
      >
        {isSyncing && (
          <span
            style={{
              width: "0.75rem",
              height: "0.75rem",
              border: "2px solid currentColor",
              borderRightColor: "transparent",
              borderRadius: "50%",
              display: "inline-block",
              animation: "spin 0.6s linear infinite",
            }}
          />
        )}
        <span>{status || "Sync now"}</span>
      </button>

      <style jsx global>{`
        @keyframes spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}
