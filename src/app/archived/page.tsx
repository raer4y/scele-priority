import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { tasks, courses } from "@/lib/db/schema";
import Navigation from "@/components/Navigation";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { cleanCourseName } from "@/lib/course-name";
import { getDefaultCourseColor } from "@/lib/format-date";
import ArchivedClient, { ArchivedTaskRow } from "./ArchivedClient";

export default async function ArchivedPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const db = await getDb();
  const baseUrl = process.env.SCELE_BASE_URL || "https://scele.cs.ui.ac.id";

  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      archivedState: tasks.archivedState,
      submitted: tasks.submitted,
      graded: tasks.graded,
      dueAt: tasks.dueAt,
      snoozedUntil: tasks.snoozedUntil,
      externalUrl: tasks.externalUrl,
      courseName: courses.name,
      courseNickname: courses.nickname,
      courseColor: courses.color,
      courseVisible: courses.visible,
      moodleCourseId: courses.moodleCourseId,
    })
    .from(tasks)
    .leftJoin(courses, eq(tasks.courseId, courses.id))
    .where(eq(tasks.userId, user.id));

  const nowMs = Date.now();
  const items: ArchivedTaskRow[] = rows
    .filter((t: any) => {
      if (t.courseVisible === false) return false;
      const isSnoozed = t.snoozedUntil && new Date(t.snoozedUntil).getTime() > nowMs;
      return t.archivedState === "manual" || t.archivedState === "auto" || t.submitted || isSnoozed;
    })
    .map((t: any) => {
      const isSnoozed = Boolean(
        t.archivedState === "none" &&
          !t.submitted &&
          t.snoozedUntil &&
          new Date(t.snoozedUntil).getTime() > nowMs
      );
      const displayName = t.courseName
        ? t.courseNickname?.trim() || cleanCourseName(t.courseName)
        : "Personal";
      return {
        id: t.id,
        title: t.title,
        courseDisplayName: displayName,
        courseColor: t.courseName ? t.courseColor || getDefaultCourseColor(t.courseName) : "#86868b",
        archivedState: t.archivedState,
        submitted: Boolean(t.submitted),
        graded: Boolean(t.graded),
        isSnoozed,
        snoozedUntil: t.snoozedUntil ? new Date(t.snoozedUntil).toISOString() : null,
        dueAt: t.dueAt ? new Date(t.dueAt).toISOString() : null,
        externalUrl:
          t.externalUrl ||
          (t.moodleCourseId ? `${baseUrl}/course/view.php?id=${t.moodleCourseId}` : null),
      };
    })
    .sort((a: ArchivedTaskRow, b: ArchivedTaskRow) => {
      const da = a.dueAt ? new Date(a.dueAt).getTime() : 0;
      const dbTime = b.dueAt ? new Date(b.dueAt).getTime() : 0;
      return dbTime - da;
    });

  return (
    <div>
      <Navigation />

      <main className="app-container">
        <div style={{ marginBottom: "1.5rem" }}>
          <Link href="/" className="muted" style={{ display: "inline-block", marginBottom: "0.25rem", fontSize: "0.88rem" }}>
            ← Back to Dashboard
          </Link>
          <h1>Archived &amp; Snoozed</h1>
          <p className="muted" style={{ margin: 0 }}>
            Daftar tugas yang sudah di-submit, diarsipkan manual, atau sedang di-snooze.
          </p>
        </div>

        <ArchivedClient initialItems={items} timezone={user.timezone} />
      </main>
    </div>
  );
}
