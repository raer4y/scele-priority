import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  sceleConnections,
  courses,
  tasks,
  announcements,
  courseMaterials,
  exams,
} from "@/lib/db/schema";
import { calculatePriority } from "@/lib/priority/engine";
import { syncUserData } from "@/lib/scele/sync";
import Navigation from "@/components/Navigation";
import CalendarModal from "@/components/CalendarModal";
import SyncButton from "@/components/SyncButton";
import { getFeedToken } from "@/lib/calendar/feed";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq, desc } from "drizzle-orm";
import Link from "next/link";
import SceleGuideModal from "@/components/SceleGuideModal";
import { cleanCourseName } from "@/lib/course-name";
import { getDefaultCourseColor, formatShortDate, formatDeadline, formatRelativeCountdown } from "@/lib/format-date";
import DashboardClient from "@/components/dashboard/DashboardClient";
import type {
  DashboardTaskItem,
  DashboardCourse,
  DashboardAnnouncement,
  DashboardMaterial,
  DashboardExamItem,
} from "@/components/dashboard/types";

interface DashboardPageProps {
  searchParams: Promise<{ error?: string; task?: string }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolved = await searchParams;
  const errorMsg = resolved.error;
  const initialOpenTaskId = resolved.task || null;

  const db = await getDb();
  const baseUrl = process.env.SCELE_BASE_URL || "https://scele.cs.ui.ac.id";

  // 1. Check SCELE connection
  const connList = await db.select().from(sceleConnections).where(eq(sceleConnections.userId, user.id));
  const connection = connList[0];

  // 2. Fetch courses
  let userCourses = await db.select().from(courses).where(eq(courses.userId, user.id));
  let allTasks = await db.select().from(tasks).where(eq(tasks.userId, user.id));

  // Check if any active SCELE task is missing a direct /mod/ activity link (e.g. first visit after upgrade)
  const needsLinkBackfill = allTasks.some(
    (t: any) =>
      t.type !== "custom" &&
      !t.submitted &&
      t.archivedState === "none" &&
      (!t.externalUrl || !t.externalUrl.includes("/mod/"))
  );

  // Auto-sync if not synced yet, missing direct links, or stale (> 45 min)
  if (connection && connection.status === "connected") {
    const minutesSinceLastSync = connection.lastSyncedAt
      ? (Date.now() - new Date(connection.lastSyncedAt).getTime()) / (1000 * 60)
      : 9999;

    if (userCourses.length === 0 || (needsLinkBackfill && minutesSinceLastSync > 2)) {
      await syncUserData(user.id, { sendPush: false });
      userCourses = await db.select().from(courses).where(eq(courses.userId, user.id));
      allTasks = await db.select().from(tasks).where(eq(tasks.userId, user.id));
    } else if (minutesSinceLastSync > 45) {
      syncUserData(user.id, { sendPush: false }).catch((err) => console.error("Background auto-sync failed:", err));
    }
  }

  const courseMap = new Map<string, DashboardCourse>();
  const dashboardCourses: DashboardCourse[] = [];

  for (const c of userCourses) {
    const dc: DashboardCourse = {
      id: c.id,
      moodleCourseId: c.moodleCourseId,
      name: c.name,
      displayName: c.nickname?.trim() || cleanCourseName(c.name),
      nickname: c.nickname ?? null,
      color: c.color || getDefaultCourseColor(c.name),
      priority: c.priority || "normal",
      visible: c.visible !== false,
      muted: Boolean(c.muted),
      sceleUrl: `${baseUrl}/course/view.php?id=${c.moodleCourseId}`,
    };
    courseMap.set(c.id, dc);
    dashboardCourses.push(dc);
  }

  // 3. Fetch announcements, course materials, and exams in parallel
  const [rawAnnouncements, rawMaterials, rawExams] = await Promise.all([
    db
      .select()
      .from(announcements)
      .where(eq(announcements.userId, user.id))
      .orderBy(desc(announcements.postedAt))
      .limit(20),
    db
      .select()
      .from(courseMaterials)
      .where(eq(courseMaterials.userId, user.id))
      .limit(300),
    db
      .select()
      .from(exams)
      .where(eq(exams.userId, user.id)),
  ]);

  const nowMs = Date.now();
  const upcomingExamsSoon = rawExams
    .filter((ex: any) => {
      if (!ex.startAt) return false;
      const startMs = new Date(ex.startAt).getTime();
      return startMs >= nowMs - 2 * 60 * 60 * 1000 && startMs <= nowMs + 7 * 24 * 60 * 60 * 1000;
    })
    .sort((a: any, b: any) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
    .slice(0, 2);

  const dashboardExams: DashboardExamItem[] = rawExams.map((ex: any) => ({
    id: ex.id,
    courseName: ex.courseName,
    examType: ex.examType,
    startAt: ex.startAt ? new Date(ex.startAt).toISOString() : null,
    endAt: ex.endAt ? new Date(ex.endAt).toISOString() : null,
    room: ex.room ?? null,
    building: ex.building ?? null,
    seat: ex.seat ?? null,
    seatMapUrl: ex.seatMapUrl ?? null,
  }));

  const now = new Date();
  const dashboardTasks: DashboardTaskItem[] = [];

  for (const t of allTasks) {
    const course = t.courseId ? courseMap.get(t.courseId) : null;
    // Skip tasks belonging to hidden courses (allow custom tasks with courseId === null)
    if (t.courseId && (!course || !course.visible)) continue;
    // Skip submitted or manually/auto archived items
    if (t.submitted || t.archivedState !== "none") continue;

    const dueTime = t.dueAt ? new Date(t.dueAt).getTime() : null;
    const hoursLeft = dueTime ? (dueTime - now.getTime()) / (1000 * 60 * 60) : 9999;
    const isOverdue = hoursLeft < 0;
    const daysOverdue = isOverdue ? Math.abs(hoursLeft) / 24 : 0;

    const priority = calculatePriority({
      hoursLeft,
      gradeWeight: t.gradeWeight,
      effort: (t.effort as any) || "M",
      coursePriority: (course?.priority as any) || "normal",
      isOverdue,
      acceptsLate: t.acceptsLate,
    });

    const isSnoozed = Boolean(t.snoozedUntil && new Date(t.snoozedUntil) > now);
    const isMissed = isOverdue && daysOverdue > 14;

    const bucket: DashboardTaskItem["bucket"] = isSnoozed
      ? "snoozed"
      : isMissed
      ? "missed"
      : hoursLeft <= 7 * 24
      ? "thisWeek"
      : "later";

    dashboardTasks.push({
      id: t.id,
      courseId: t.courseId ?? null,
      courseName: course?.name || "Personal",
      courseDisplayName: course?.displayName || "Personal",
      courseColor: course?.color || "#86868b",
      courseUrl: course?.sceleUrl || null,
      type: t.type,
      moodleRef: t.moodleRef,
      title: t.title,
      dueAt: t.dueAt ? new Date(t.dueAt).toISOString() : null,
      cutoffAt: t.cutoffAt ? new Date(t.cutoffAt).toISOString() : null,
      previousDueAt: t.previousDueAt ? new Date(t.previousDueAt).toISOString() : null,
      dueChangedAt: t.dueChangedAt ? new Date(t.dueChangedAt).toISOString() : null,
      externalUrl: t.externalUrl || course?.sceleUrl || null,
      description: t.description ?? null,
      attachments: Array.isArray(t.attachments) ? (t.attachments as any[]) : [],
      notes: t.notes ?? null,
      subtasks: Array.isArray(t.subtasks) ? (t.subtasks as any[]) : [],
      inProgress: Boolean(t.inProgress),
      timeLimitMinutes: t.timeLimitMinutes ?? null,
      submitted: Boolean(t.submitted),
      graded: Boolean(t.graded),
      archivedState: t.archivedState,
      pinned: Boolean(t.pinned),
      snoozedUntil: t.snoozedUntil ? new Date(t.snoozedUntil).toISOString() : null,
      effort: (["S", "M", "L", "XL"].includes(t.effort) ? t.effort : "M") as "S" | "M" | "L" | "XL",
      acceptsLate: Boolean(t.acceptsLate),
      score: priority.score,
      reason: t.pinned ? `Pinned · ${priority.reason}` : priority.reason,
      isOverdue,
      bucket,
    });
  }

  const dashboardAnnouncements: DashboardAnnouncement[] = rawAnnouncements
    .map((a: any) => {
      const course = courseMap.get(a.courseId);
      if (!course || !course.visible) return null;
      return {
        id: a.id,
        courseId: a.courseId,
        courseDisplayName: course.displayName,
        courseColor: course.color,
        title: a.title,
        message: a.message ?? null,
        author: a.author ?? null,
        url: a.url ?? null,
        postedAt: new Date(a.postedAt).toISOString(),
      };
    })
    .filter((x: any): x is DashboardAnnouncement => x !== null);

  const dashboardMaterials: DashboardMaterial[] = rawMaterials
    .map((m: any) => {
      const course = courseMap.get(m.courseId);
      if (!course || !course.visible) return null;
      return {
        id: m.id,
        courseId: m.courseId,
        courseDisplayName: course.displayName,
        courseColor: course.color,
        sectionName: m.sectionName ?? null,
        title: m.title,
        modname: m.modname,
        url: m.url,
      };
    })
    .filter((x: any): x is DashboardMaterial => x !== null);

  const lastSyncedFormatted = connection?.lastSyncedAt
    ? formatShortDate(connection.lastSyncedAt, user.timezone)
    : "Never";

  const feedToken = await getFeedToken(user.id);
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "localhost:3000";
  const protocol = /^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https";
  const feedUrl = feedToken ? `${protocol}://${host}/api/calendar/${feedToken}` : null;

  return (
    <div>
      <Navigation />

      <main className="app-container">
        {errorMsg && <p className="error">{errorMsg}</p>}

        {connection?.status === "needs_reauth" && (
          <div className="glass-banner banner-error">
            <div>
              <strong>Notice:</strong> Your SCELE key has expired or was revoked. Please{" "}
              <Link href="/settings">reconnect your key in Settings</Link>.
            </div>
          </div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            flexWrap: "wrap",
            gap: "1rem",
            marginBottom: "1.25rem",
          }}
        >
          <div>
            <h1>Dashboard</h1>
            <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
              Last synced: <strong>{lastSyncedFormatted}</strong>
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <CalendarModal feedUrl={feedUrl} />
            {connection && <SyncButton />}
          </div>
        </div>

        {!connection && (
          <div className="card" style={{ borderLeft: "4px solid var(--accent-color)" }}>
            <h3 style={{ marginTop: 0 }}>Connect your SCELE Account</h3>
            <p className="muted">
              You have not connected your SCELE key yet. Link your security key to start prioritizing assignments.
            </p>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.75rem" }}>
              <Link href="/settings" className="btn btn-primary">
                Go to Settings
              </Link>
              <SceleGuideModal buttonText="Visual Guide 📸" />
            </div>
          </div>
        )}

        {upcomingExamsSoon.length > 0 && (
          <div className="exam-banner">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBottom: "0.55rem" }}>
              <strong style={{ fontSize: "0.92rem" }}>🎓 Ujian Terdekat (SIBANGKU)</strong>
              <Link href="/exams" style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                Lihat semua →
              </Link>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0.6rem" }}>
              {upcomingExamsSoon.map((ex: any) => {
                const cd = formatRelativeCountdown(ex.startAt, nowMs);
                return (
                  <Link
                    key={ex.id}
                    href="/exams"
                    className="exam-banner-item"
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                      <span className="pill pill-purple" style={{ fontSize: "0.7rem" }}>{ex.examType}</span>
                      {cd && (
                        <span className={`pill pill-${cd.tone === "red" ? "red" : cd.tone === "orange" ? "orange" : "neutral"}`} style={{ fontSize: "0.7rem" }}>
                          {cd.label}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: "0.9rem", marginTop: "0.3rem", color: "var(--text-primary)" }}>
                      {ex.courseName}
                    </div>
                    <div className="muted" style={{ fontSize: "0.78rem", marginTop: "0.15rem" }}>
                      {formatDeadline(ex.startAt, user.timezone)} ·{" "}
                      <strong>{ex.room ? `Ruang ${ex.room}` : "Ruang menyusul"}</strong>
                      {ex.seat ? ` · Kursi ${ex.seat}` : ""}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        <DashboardClient
          initialTasks={dashboardTasks}
          courses={dashboardCourses}
          announcements={dashboardAnnouncements}
          materials={dashboardMaterials}
          exams={dashboardExams}
          timezone={user.timezone}
          hasConnection={Boolean(connection && connection.status === "connected")}
          initialOpenTaskId={initialOpenTaskId}
        />
      </main>
    </div>
  );
}
