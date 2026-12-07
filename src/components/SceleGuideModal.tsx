"use client";

import { useState, useEffect } from "react";
import Image from "next/image";

interface SceleGuideModalProps {
  buttonText?: string;
  className?: string;
  style?: React.CSSProperties;
}

const STEPS = [
  {
    step: 1,
    title: "1. Click 'Preferences'",
    subtitle: "Select Preferences from your user menu in SCELE",
    instruction: "Log in to SCELE, open your user menu in the top right corner (click your profile avatar/name), then click 'Preferences'.",
    image: "/guide/step-1.png?v=5",
    alt: "SCELE showing user dropdown with Preferences highlighted in red",
    tip: "You can also visit scele.cs.ui.ac.id/user/preferences.php directly while logged in.",
  },
  {
    step: 2,
    title: "2. Select 'Security keys'",
    subtitle: "Find the security keys page under User account",
    instruction: "On the Preferences page, locate the 'User account' box on the left and click 'Security keys'.",
    image: "/guide/step-2.png?v=5",
    alt: "Preferences page highlighting Security keys under User account in red",
    tip: "Direct shortcut: scele.cs.ui.ac.id/user/managetoken.php takes you straight there.",
  },
  {
    step: 3,
    title: "3. Copy 'Moodle mobile web service' Key",
    subtitle: "Extract the 32-character hex key",
    instruction: "In the Security keys table, locate the row where Service is 'Moodle mobile web service'. Copy the 32-character code in the 'Key' column and paste it here.",
    image: "/guide/step-3.png?v=5",
    alt: "Security keys table highlighting Moodle mobile web service and the copy key column in red",
    tip: "Make sure you copy the key for 'Moodle mobile web service', not other services.",
  },
];

export default function SceleGuideModal({
  buttonText = "View Visual Guide 📸",
  className = "btn btn-secondary",
  style,
}: SceleGuideModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);

  // Close on Escape or arrow navigation
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!isOpen) return;
      if (e.key === "Escape") {
        setIsOpen(false);
      } else if (e.key === "ArrowRight") {
        setCurrentStep((prev) => Math.min(prev + 1, STEPS.length - 1));
      } else if (e.key === "ArrowLeft") {
        setCurrentStep((prev) => Math.max(prev - 1, 0));
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const stepData = STEPS[currentStep];

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={className}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.45rem",
          cursor: "pointer",
          fontSize: "0.85rem",
          ...style,
        }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
        <span>{buttonText}</span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guide-modal-title"
          onClick={() => setIsOpen(false)}
          className="guide-modal-backdrop"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="card guide-modal-sheet"
          >
            {/* Mobile Sheet Drag Indicator Handle */}
            <div className="sheet-drag-handle mobile-only" aria-hidden="true" />

            {/* Modal Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexShrink: 0 }}>
              <div>
                <h2 id="guide-modal-title" style={{ margin: "0 0 0.25rem 0", fontSize: "1.2rem" }}>
                  How to Get Your SCELE Security Key
                </h2>
                <p className="muted" style={{ margin: 0, fontSize: "0.825rem" }}>
                  Step-by-step visual tutorial to find and copy your Moodle mobile web service token.
                </p>
              </div>

              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexShrink: 0 }}>
                <a
                  href="https://scele.cs.ui.ac.id/user/managetoken.php"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost"
                  style={{ fontSize: "0.8rem", padding: "0.35rem 0.65rem", whiteSpace: "nowrap" }}
                  title="Open SCELE Security Keys directly"
                >
                  Open SCELE ↗
                </a>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="btn-ghost"
                  style={{ fontSize: "1.1rem", padding: "0.25rem 0.5rem", lineHeight: 1 }}
                  aria-label="Close modal"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Stepper Tabs */}
            <div
              style={{
                display: "flex",
                gap: "0.5rem",
                overflowX: "auto",
                paddingBottom: "4px",
                borderBottom: "1px solid var(--border-light)",
                flexShrink: 0,
              }}
            >
              {STEPS.map((s, idx) => (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setCurrentStep(idx)}
                  className={`pill ${currentStep === idx ? "pill-blue" : ""}`}
                  style={{
                    background: currentStep === idx ? "var(--accent-color)" : "var(--surface-tertiary)",
                    color: currentStep === idx ? "#ffffff" : "var(--text-secondary)",
                    border: "none",
                    cursor: "pointer",
                    padding: "0.35rem 0.85rem",
                    fontSize: "0.825rem",
                    fontWeight: currentStep === idx ? 600 : 400,
                    whiteSpace: "nowrap",
                    transition: "all 150ms ease",
                  }}
                >
                  Step {s.step}
                </button>
              ))}
            </div>

            {/* Dedicated Scrollable Body so image is NEVER squashed */}
            <div className="guide-modal-scrollable">
              {/* Step Description */}
              <div style={{ background: "var(--surface-tertiary)", padding: "0.85rem 1rem", borderRadius: "var(--radius-sm)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "0.5rem" }}>
                  <strong style={{ fontSize: "0.95rem", color: "var(--text-primary)" }}>{stepData.title}</strong>
                  <span className="muted" style={{ fontSize: "0.75rem" }}>Step {currentStep + 1} of {STEPS.length}</span>
                </div>
                <p style={{ margin: "0.35rem 0 0 0", fontSize: "0.875rem", lineHeight: 1.5, color: "var(--text-primary)" }}>
                  {stepData.instruction}
                </p>
              </div>

              {/* Step Image */}
              <div className="guide-modal-image-box">
                <Image
                  src={stepData.image}
                  alt={stepData.alt}
                  width={1024}
                  height={463}
                  className="guide-modal-image"
                  priority
                />
              </div>

              {/* Tip & Direct Link */}
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                <span style={{ fontSize: "1rem" }}>💡</span>
                <span>{stepData.tip}</span>
              </div>
            </div>

            {/* Footer Navigation */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                paddingTop: "0.5rem",
                borderTop: "1px solid var(--border-light)",
                flexWrap: "wrap",
                gap: "0.5rem",
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setCurrentStep((prev) => Math.max(prev - 1, 0))}
                disabled={currentStep === 0}
                className="btn-secondary"
                style={{
                  fontSize: "0.85rem",
                  opacity: currentStep === 0 ? 0.4 : 1,
                  cursor: currentStep === 0 ? "not-allowed" : "pointer",
                }}
              >
                ← Back
              </button>

              <div style={{ display: "flex", gap: "0.4rem" }}>
                {STEPS.map((_, idx) => (
                  <span
                    key={idx}
                    onClick={() => setCurrentStep(idx)}
                    style={{
                      width: currentStep === idx ? "1.25rem" : "0.5rem",
                      height: "0.5rem",
                      borderRadius: "9999px",
                      background: currentStep === idx ? "var(--accent-color)" : "var(--border-light)",
                      display: "inline-block",
                      cursor: "pointer",
                      transition: "all 200ms cubic-bezier(0.16, 1, 0.3, 1)",
                    }}
                  />
                ))}
              </div>

              {currentStep < STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentStep((prev) => Math.min(prev + 1, STEPS.length - 1))}
                  className="btn btn-primary"
                  style={{ fontSize: "0.85rem" }}
                >
                  Next Step →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="btn btn-primary"
                  style={{ fontSize: "0.85rem" }}
                >
                  Got it! Enter key ✓
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
