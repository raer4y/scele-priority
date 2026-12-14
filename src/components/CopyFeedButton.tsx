"use client";

import { useState } from "react";

export default function CopyFeedButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.85rem" }}>
      <input
        type="text"
        readOnly
        value={url}
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: "0.85rem",
          padding: "0.5rem 0.75rem",
          backgroundColor: "var(--surface-tertiary)",
          border: "1px solid var(--border-light)",
          borderRadius: "var(--radius-sm)",
          color: "var(--text-primary)",
          flex: 1,
          minWidth: "16rem",
        }}
        onClick={(e) => (e.target as HTMLInputElement).select()}
      />
      <button
        type="button"
        onClick={handleCopy}
        className={copied ? "btn-secondary pill-green" : "btn-secondary"}
        style={{
          whiteSpace: "nowrap",
          transition: "background-color 140ms var(--ease-out), color 140ms var(--ease-out), transform 100ms var(--spring-press)",
          fontWeight: 600,
        }}
      >
        {copied ? "✓ Copied to clipboard" : "Copy link"}
      </button>
    </div>
  );
}
