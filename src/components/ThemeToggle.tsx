"use client";

import { useEffect, useState } from "react";

type ThemeMode = "system" | "light" | "dark";

export default function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("system");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("scele-theme") as ThemeMode | null;
      if (saved === "light" || saved === "dark" || saved === "system") {
        setMode(saved);
        applyTheme(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  function applyTheme(next: ThemeMode) {
    const root = document.documentElement;
    if (next === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", next);
    }
  }

  function cycleTheme() {
    const order: ThemeMode[] = ["system", "light", "dark"];
    const next = order[(order.indexOf(mode) + 1) % order.length];
    setMode(next);
    applyTheme(next);
    try {
      localStorage.setItem("scele-theme", next);
    } catch {
      // ignore
    }
  }

  const label = mode === "dark" ? "🌙" : mode === "light" ? "☀️" : "◐";
  const title =
    mode === "dark"
      ? "Theme: Dark (click to switch to System)"
      : mode === "light"
      ? "Theme: Light (click to switch to Dark)"
      : "Theme: System (click to switch to Light)";

  return (
    <button
      type="button"
      onClick={cycleTheme}
      className="btn-ghost theme-toggle-btn"
      title={title}
      aria-label={title}
      style={{
        fontSize: "0.9rem",
        padding: "0.28rem 0.55rem",
        minHeight: "32px",
        lineHeight: 1,
        borderRadius: "var(--radius-pill)",
      }}
    >
      {label}
    </button>
  );
}
