import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { courses, userPreferences } from "@/lib/db/schema";
import Navigation from "@/components/Navigation";
import CoursesManager from "@/components/CoursesManager";
import { getDefaultCourseColor } from "@/lib/format-date";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";

export default async function CoursesPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const db = await getDb();
  const baseUrl = process.env.SCELE_BASE_URL || "https://scele.cs.ui.ac.id";

  const userCourses = await db
    .select({
      id: courses.id,
      moodleCourseId: courses.moodleCourseId,
      name: courses.name,
      nickname: courses.nickname,
      color: courses.color,
      term: courses.term,
      priority: courses.priority,
      visible: courses.visible,
      muted: courses.muted,
    })
    .from(courses)
    .where(eq(courses.userId, user.id));

  const prefList = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, user.id));

  const includeOlderTerms = prefList[0]?.includeOlderTerms || false;

  const formattedCourses = userCourses.map((c: any) => ({
    id: c.id,
    name: c.name,
    nickname: c.nickname || "",
    color: c.color || getDefaultCourseColor(c.name),
    term: c.term,
    priority: c.priority,
    visible: c.visible,
    muted: Boolean(c.muted),
    sceleUrl: `${baseUrl}/course/view.php?id=${c.moodleCourseId}`,
  }));

  return (
    <div>
      <Navigation />

      <main className="app-container">
        <div style={{ marginBottom: "1.5rem" }}>
          <h1>Courses</h1>
          <p className="muted" style={{ margin: 0 }}>
            Atur visibilitas, alias singkat, warna label, prioritas, dan mute notifikasi per mata kuliah.
          </p>
        </div>

        <CoursesManager
          initialCourses={formattedCourses}
          initialIncludeOlderTerms={includeOlderTerms}
        />
      </main>
    </div>
  );
}
