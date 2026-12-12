"use client";

import { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

interface RefreshGradesButtonProps {
  courseFilter?: string;
  courseId?: string;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
}

export default function RefreshGradesButton({
  courseFilter,
  courseId,
  label = "Refresh grades",
  className = "btn btn-secondary",
  style,
}: RefreshGradesButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isClicked, setIsClicked] = useState(false);

  const isRefreshing = isPending || isClicked;

  // Once transition finishes, release the clicked lock
  useEffect(() => {
    if (!isPending && isClicked) {
      const timer = setTimeout(() => {
        setIsClicked(false);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isPending, isClicked]);

  // Fallback safety timeout (15s max) in case SCELE scraping hangs
  useEffect(() => {
    if (isClicked) {
      const safety = setTimeout(() => {
        setIsClicked(false);
      }, 15000);
      return () => clearTimeout(safety);
    }
  }, [isClicked]);

  const handleRefresh = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isRefreshing) return;

    setIsClicked(true);

    const timestamp = Date.now();
    let targetUrl: string;

    if (courseId) {
      targetUrl = `/grades/${encodeURIComponent(courseId)}?refresh=true&_t=${timestamp}`;
    } else if (courseFilter && courseFilter !== "all") {
      targetUrl = `/grades?courseId=${encodeURIComponent(courseFilter)}&refresh=true&_t=${timestamp}`;
    } else {
      targetUrl = `/grades?refresh=true&_t=${timestamp}`;
    }

    startTransition(() => {
      router.push(targetUrl);
      router.refresh();
    });
  };

  return (
    <button
      type="button"
      onClick={handleRefresh}
      disabled={isRefreshing}
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.45rem",
        fontSize: "0.85rem",
        cursor: isRefreshing ? "wait" : "pointer",
        opacity: isRefreshing ? 0.8 : 1,
        transition: "opacity 160ms cubic-bezier(0.16, 1, 0.3, 1), background-color 140ms ease",
        ...style,
      }}
      aria-live="polite"
      aria-busy={isRefreshing}
      title={isRefreshing ? "Fetching latest grades from SCELE..." : "Fetch fresh grades directly from SCELE"}
    >
      {isRefreshing ? (
        <>
          <span
            style={{
              width: "0.825rem",
              height: "0.825rem",
              border: "2px solid currentColor",
              borderRightColor: "transparent",
              borderRadius: "50%",
              display: "inline-block",
              animation: "refresh-spin 0.65s linear infinite",
              flexShrink: 0,
            }}
            aria-hidden="true"
          />
          <span>Refreshing from SCELE...</span>
        </>
      ) : (
        <>
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          >
            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
            <path d="M16 21h5v-5" />
          </svg>
          <span>{label}</span>
        </>
      )}

      <style jsx>{`
        @keyframes refresh-spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </button>
  );
}
