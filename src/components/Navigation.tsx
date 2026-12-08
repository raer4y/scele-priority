"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import ThemeToggle from "./ThemeToggle";

export default function Navigation() {
  const pathname = usePathname();

  // Register Service Worker early on every page so offline caching & push stay fresh
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const isHome = pathname === "/";
  const isExams = pathname.startsWith("/exams");
  const isGrades = pathname.startsWith("/grades");
  const isCourses = pathname.startsWith("/courses");
  const isSettings = pathname.startsWith("/settings");

  return (
    <>
      {/* Top Header */}
      <header className="apple-header">
        <nav className="apple-nav">
          <Link href="/" className="apple-brand" style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}>
            <Image
              src="/logo.svg"
              alt="SCELE Logo"
              width={26}
              height={26}
              style={{ borderRadius: "7px", overflow: "hidden", display: "inline-block", flexShrink: 0 }}
              priority
            />
            <span style={{ display: "inline-flex", alignItems: "baseline", gap: "0.35rem" }}>
              <span className="apple-brand-title">SCELE</span>
              <span className="apple-brand-sub">Priority</span>
            </span>
          </Link>

          {/* Desktop Navigation Links */}
          <div className="apple-nav-links desktop-only">
            <Link
              href="/"
              prefetch={true}
              className={`apple-nav-item ${isHome ? "active" : ""}`}
            >
              Dashboard
            </Link>
            <Link
              href="/exams"
              prefetch={true}
              className={`apple-nav-item ${isExams ? "active" : ""}`}
            >
              Exams
            </Link>
            <Link
              href="/grades"
              prefetch={true}
              className={`apple-nav-item ${isGrades ? "active" : ""}`}
            >
              Grades
            </Link>
            <Link
              href="/courses"
              prefetch={true}
              className={`apple-nav-item ${isCourses ? "active" : ""}`}
            >
              Courses
            </Link>
            <Link
              href="/settings"
              prefetch={true}
              className={`apple-nav-item ${isSettings ? "active" : ""}`}
            >
              Settings
            </Link>

            <ThemeToggle />

            <form action="/api/auth/logout" method="POST" style={{ display: "inline" }}>
              <button type="submit" className="nav-logout-btn">
                Log out
              </button>
            </form>
          </div>

          {/* Mobile Header Quick Theme & Logout */}
          <div className="mobile-only" style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
            <ThemeToggle />
            <form action="/api/auth/logout" method="POST" style={{ display: "inline" }}>
              <button
                type="submit"
                className="btn-ghost"
                style={{
                  fontSize: "0.75rem",
                  padding: "0.25rem 0.55rem",
                  minHeight: "32px",
                  color: "var(--text-secondary)",
                }}
                title="Log out"
              >
                Log out
              </button>
            </form>
          </div>
        </nav>
      </header>

      {/* Dedicated Native Mobile Bottom Tab Bar */}
      <nav className="mobile-tab-bar" aria-label="Mobile Navigation">
        <div className="mobile-tab-bar-inner">
          {/* Tab 1: Tasks / Dashboard */}
          <Link
            href="/"
            prefetch={true}
            className={`mobile-tab-item ${isHome ? "active" : ""}`}
          >
            <div className="mobile-tab-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isHome ? "2.4" : "1.8"} strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </div>
            <span className="mobile-tab-label">Tasks</span>
          </Link>

          {/* Tab 2: Exams */}
          <Link
            href="/exams"
            prefetch={true}
            className={`mobile-tab-item ${isExams ? "active" : ""}`}
          >
            <div className="mobile-tab-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isExams ? "2.4" : "1.8"} strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                <path d="M6 12v5c3 3 9 3 12 0v-5" />
              </svg>
            </div>
            <span className="mobile-tab-label">Exams</span>
          </Link>

          {/* Tab 3: Grades */}
          <Link
            href="/grades"
            prefetch={true}
            className={`mobile-tab-item ${isGrades ? "active" : ""}`}
          >
            <div className="mobile-tab-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isGrades ? "2.4" : "1.8"} strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 20V10" />
                <path d="M12 20V4" />
                <path d="M6 20v-6" />
              </svg>
            </div>
            <span className="mobile-tab-label">Grades</span>
          </Link>

          {/* Tab 3: Courses */}
          <Link
            href="/courses"
            prefetch={true}
            className={`mobile-tab-item ${isCourses ? "active" : ""}`}
          >
            <div className="mobile-tab-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isCourses ? "2.4" : "1.8"} strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z" />
                <path d="M6 6h10" />
                <path d="M6 10h10" />
              </svg>
            </div>
            <span className="mobile-tab-label">Courses</span>
          </Link>

          {/* Tab 4: Settings */}
          <Link
            href="/settings"
            prefetch={true}
            className={`mobile-tab-item ${isSettings ? "active" : ""}`}
          >
            <div className="mobile-tab-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isSettings ? "2.4" : "1.8"} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </div>
            <span className="mobile-tab-label">Settings</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
