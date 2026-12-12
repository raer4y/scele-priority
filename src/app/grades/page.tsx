import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { courses, gradesCache, sceleConnections } from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/token";
import { SceleClient } from "@/lib/scele/client";
import Navigation from "@/components/Navigation";
import GradesCourseFilter from "@/components/GradesCourseFilter";
import { redirect } from "next/navigation";
import { eq, and } from "drizzle-orm";
import Link from "next/link";
import RefreshGradesButton from "@/components/RefreshGradesButton";
import { cleanCourseName } from "@/lib/course-name";

interface GradesPageProps {
  searchParams: Promise<{ courseId?: string; refresh?: string }>;
}

function hasMark(grade: string | null | undefined): boolean {
  if (!grade) return false;
  const trimmed = grade.trim();
  return (
    trimmed !== "" &&
    trimmed !== "-" &&
    trimmed !== "–" &&
    trimmed !== "—" &&
    trimmed.toLowerCase() !== "null" &&
    trimmed.toLowerCase() !== "n/a" &&
    trimmed.toLowerCase() !== "none"
  );
}

function parseMarkNumber(gradeStr: string): number | null {
  const normalized = gradeStr.replace(",", ".");
  const match = normalized.match(/-?\d+(\.\d+)?/);
  if (match) {
    const val = parseFloat(match[0]);
    return isNaN(val) ? null : val;
  }
  return null;
}

function cleanFeedback(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim();
}

interface GradedItem {
  id: number;
  name: string;
  grade: string;
  numericGrade: number | null;
  range: string;
  percentage: string;
  weight: string;
  feedback: string;
}

interface CourseGradeGroup {
  courseId: string;
  courseName: string;
  lastUpdated: string;
  courseTotal: string | null;
  gradedItems: GradedItem[];
}

export default async function GradesOverviewPage({ searchParams }: GradesPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolved = await searchParams;
  const courseFilter = resolved.courseId;
  const forceRefresh = resolved.refresh === "true";

  const db = await getDb();

  // 1. Fetch user's active/selected courses (visible = true per user configuration on /courses)
  const allSelectedCourses = await db
    .select({
      id: courses.id,
      name: courses.name,
      moodleCourseId: courses.moodleCourseId,
      visible: courses.visible,
    })
    .from(courses)
    .where(and(eq(courses.userId, user.id), eq(courses.visible, true)));

  // If a specific course is selected via filter dropdown, focus on it; otherwise include all selected courses
  const targetCourses = courseFilter && courseFilter !== "all"
    ? allSelectedCourses.filter((c: any) => c.id === courseFilter)
    : allSelectedCourses;

  // 2. Fetch connection to enable on-demand grade items fetching
  const connList = await db
    .select()
    .from(sceleConnections)
    .where(eq(sceleConnections.userId, user.id));
  const connection = connList[0];

  // 3. Fetch existing grades cache
  const cachedGrades = await db
    .select()
    .from(gradesCache)
    .where(eq(gradesCache.userId, user.id));

  const gradeMap = new Map<string, typeof cachedGrades[0]>();
  for (const g of cachedGrades) {
    gradeMap.set(g.courseId, g);
  }

  // 4. On-demand fetch for courses that lack item breakdown or if refresh is requested
  if (connection && connection.status === "connected") {
    const coursesToFetch = targetCourses.filter((c: any) => {
      if (forceRefresh) return true;
      const cached = gradeMap.get(c.id);
      return !cached || !Array.isArray(cached.payload);
    });

    if (coursesToFetch.length > 0) {
      try {
        const token = decryptToken(connection.encryptedToken, connection.nonce, user.id);
        const client = new SceleClient(token);

        await Promise.allSettled(
          coursesToFetch.map(async (c: any) => {
            try {
              const res = await client.getUserGradeItems(c.moodleCourseId, connection.moodleUserId);
              if (res.success && res.data && res.data.usergrades.length > 0) {
                const items = res.data.usergrades[0].gradeitems;
                const courseTotal = items.find((i: any) => i.itemtype === "course")?.gradeformatted || null;
                const cached = gradeMap.get(c.id);

                await db
                  .insert(gradesCache)
                  .values({
                    id: cached?.id || crypto.randomUUID(),
                    userId: user.id,
                    courseId: c.id,
                    courseTotal,
                    payload: items,
                    fetchedAt: new Date(),
                  })
                  .onConflictDoUpdate({
                    target: [gradesCache.userId, gradesCache.courseId],
                    set: {
                      courseTotal,
                      payload: items,
                      fetchedAt: new Date(),
                    },
                  });

                gradeMap.set(c.id, {
                  id: cached?.id || "",
                  userId: user.id,
                  courseId: c.id,
                  courseTotal,
                  payload: items,
                  fetchedAt: new Date(),
                });
              }
            } catch {
              // Ignore single course failure
            }
          })
        );
      } catch {
        // Token decryption failed
      }
    }
  }

  // 5. Build Course Groups containing ONLY tasks/assignments that have already been graded
  const courseGroups: CourseGradeGroup[] = [];
  const allGradedItemsAcrossCourses: (GradedItem & { courseName: string })[] = [];

  for (const c of targetCourses) {
    const cached = gradeMap.get(c.id);
    const rawItems: any[] = Array.isArray(cached?.payload) ? cached!.payload : [];

    // Filter to ONLY items that have a grade mark and are NOT category headers or course totals
    const gradedItems: GradedItem[] = rawItems
      .filter((item) => {
        // Must have an actual mark/grade
        if (!hasMark(item.gradeformatted)) return false;
        // Do not include category or course total headers as assignment tasks
        if (item.itemtype === "category" || item.itemtype === "course") return false;
        return true;
      })
      .map((item) => {
        const cleanName = item.itemname || "Assignment";
        const gradeVal = (item.gradeformatted || "").trim();
        const rangeVal = item.grademin !== null && item.grademax !== null
          ? `${item.grademin}–${item.grademax}`
          : "–";
        const percentageVal = item.percentageformatted ? item.percentageformatted.trim() : "–";
        const weightVal = item.weightformatted ? item.weightformatted.trim() : "–";
        const feedbackVal = cleanFeedback(item.feedback);

        const parsed = parseMarkNumber(gradeVal);

        const gradedItem: GradedItem = {
          id: item.id,
          name: cleanName,
          grade: gradeVal,
          numericGrade: parsed,
          range: rangeVal,
          percentage: percentageVal,
          weight: weightVal,
          feedback: feedbackVal,
        };

        allGradedItemsAcrossCourses.push({
          ...gradedItem,
          courseName: c.name,
        });

        return gradedItem;
      });

    courseGroups.push({
      courseId: c.id,
      courseName: c.name,
      lastUpdated: cached?.fetchedAt
        ? new Date(cached.fetchedAt).toLocaleString("en-US", { timeZone: user.timezone })
        : "Never",
      courseTotal: cached?.courseTotal || null,
      gradedItems,
    });
  }

  // 6. Calculate summary metrics for all graded tasks
  const numericItems = allGradedItemsAcrossCourses
    .map((item) => ({ name: `${item.name} (${cleanCourseName(item.courseName)})`, val: item.numericGrade }))
    .filter((item): item is { name: string; val: number } => item.val !== null);

  let averageScoreDisplay = "–";
  let highestScoreDisplay = "–";
  let highestScoreSub = "No graded tasks";

  if (numericItems.length > 0) {
    const sum = numericItems.reduce((acc, curr) => acc + curr.val, 0);
    averageScoreDisplay = (sum / numericItems.length).toFixed(2);

    const sorted = [...numericItems].sort((a, b) => b.val - a.val);
    highestScoreDisplay = sorted[0].val.toFixed(2);
    highestScoreSub = sorted[0].name;
  }

  return (
    <div>
      <Navigation />

      <main className="app-container">
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "1rem", marginBottom: "1.5rem" }}>
          <div>
            <h1>Grades</h1>
            <p className="muted" style={{ margin: 0 }}>
              Showing only tasks and assignments that have already been graded. Ungraded tasks are excluded.
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <RefreshGradesButton courseFilter={courseFilter} />
            <Link href="/courses" className="btn btn-ghost" style={{ fontSize: "0.85rem" }}>
              Courses ({allSelectedCourses.length}) →
            </Link>
          </div>
        </div>

        {allSelectedCourses.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              No visible courses selected. Select which courses to show on the <Link href="/courses">Courses</Link> page.
            </p>
          </div>
        ) : (
          <>
            {/* Quick Summary Cards */}
            <div className="stat-grid">
              <div className="stat-card">
                <span className="stat-card-label">Graded Tasks</span>
                <span className="stat-card-value">{allGradedItemsAcrossCourses.length}</span>
                <span className="stat-card-sub desktop-only">
                  Across {targetCourses.length} selected course{targetCourses.length > 1 ? "s" : ""}
                </span>
                <span className="stat-card-sub mobile-only">
                  {targetCourses.length} courses
                </span>
              </div>

              <div className="stat-card">
                <span className="stat-card-label">Average Score</span>
                <span className="stat-card-value">{averageScoreDisplay}</span>
                <span className="stat-card-sub desktop-only">
                  {numericItems.length > 0
                    ? `From ${numericItems.length} scored task${numericItems.length > 1 ? "s" : ""}`
                    : "No numeric scores yet"}
                </span>
                <span className="stat-card-sub mobile-only">
                  {numericItems.length > 0 ? `${numericItems.length} tasks` : "–"}
                </span>
              </div>

              <div className="stat-card">
                <span className="stat-card-label">Highest Score</span>
                <span className="stat-card-value">
                  {highestScoreDisplay}
                </span>
                <span className="stat-card-sub desktop-only" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={highestScoreSub}>
                  {highestScoreSub}
                </span>
                <span className="stat-card-sub mobile-only">
                  Top mark
                </span>
              </div>
            </div>

            {/* Course Filter Dropdown if multiple courses */}
            {allSelectedCourses.length > 1 && (
              <GradesCourseFilter
                courses={allSelectedCourses}
                currentCourseId={courseFilter}
              />
            )}

            {/* Course by Course Graded Tasks Breakdown */}
            <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
              {courseGroups.map((group) => {
                const count = group.gradedItems.length;

                return (
                  <div key={group.courseId} className="card" style={{ padding: count === 0 ? "0.85rem 1rem" : "1.25rem" }}>
                    {count === 0 ? (
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "0.5rem",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                          <Link
                            href={`/grades/${group.courseId}`}
                            style={{ fontWeight: 600, fontSize: "0.95rem", color: "var(--text-primary)" }}
                          >
                            {cleanCourseName(group.courseName)}
                          </Link>
                          <span
                            className="pill pill-ghost"
                            style={{ fontSize: "0.72rem", padding: "0.15rem 0.45rem" }}
                          >
                            No graded tasks yet
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                          <span className="desktop-only" style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                            Updated: {group.lastUpdated}
                          </span>
                          <Link
                            href={`/grades/${group.courseId}`}
                            style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}
                          >
                            Details →
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "0.5rem",
                            marginBottom: "1rem",
                            paddingBottom: "0.75rem",
                            borderBottom: "1px solid var(--border-color)",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                            <Link
                              href={`/grades/${group.courseId}`}
                              style={{ fontWeight: 600, fontSize: "1.05rem", color: "var(--text-primary)" }}
                            >
                              {cleanCourseName(group.courseName)}
                            </Link>
                            <span
                              className="pill pill-neutral"
                              style={{ fontSize: "0.75rem", padding: "0.2rem 0.55rem" }}
                            >
                              {count} graded {count === 1 ? "task" : "tasks"}
                            </span>
                            {group.courseTotal && hasMark(group.courseTotal) && (
                              <span
                                className="pill pill-blue"
                                style={{ fontSize: "0.75rem", padding: "0.2rem 0.55rem" }}
                              >
                                Total: {group.courseTotal}
                              </span>
                            )}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                            <span className="desktop-only" style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                              Updated: {group.lastUpdated}
                            </span>
                            <Link
                              href={`/grades/${group.courseId}`}
                              style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}
                            >
                              Details →
                            </Link>
                          </div>
                        </div>

                        {/* Desktop Table */}
                        <div className="table-container desktop-only" style={{ margin: 0 }}>
                          <table>
                            <thead>
                              <tr>
                                <th>Grade Item</th>
                                <th style={{ whiteSpace: "nowrap" }}>Grade</th>
                                <th style={{ whiteSpace: "nowrap" }}>Range</th>
                                <th style={{ whiteSpace: "nowrap" }}>Percentage</th>
                                <th>Feedback</th>
                              </tr>
                            </thead>
                            <tbody>
                              {group.gradedItems.map((item) => {
                                const num = item.numericGrade;
                                const pillClass =
                                  num !== null && num >= 85
                                    ? "pill-green"
                                    : num !== null && num >= 70
                                    ? "pill-blue"
                                    : "pill-neutral";

                                return (
                                  <tr key={item.id}>
                                    <td style={{ fontWeight: 500, minWidth: "12rem" }}>
                                      {item.name}
                                    </td>
                                    <td style={{ whiteSpace: "nowrap" }}>
                                      <span
                                        className={`pill ${pillClass}`}
                                        style={{ fontWeight: 600, fontSize: "0.875rem", padding: "0.2rem 0.6rem" }}
                                      >
                                        {item.grade}
                                      </span>
                                    </td>
                                    <td style={{ color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                                      {item.range}
                                    </td>
                                    <td style={{ whiteSpace: "nowrap" }}>
                                      {item.percentage}
                                    </td>
                                    <td style={{ minWidth: "16rem", fontSize: "0.875rem", lineHeight: 1.45 }}>
                                      {item.feedback ? (
                                        <div
                                          style={{
                                            padding: "0.4rem 0.65rem",
                                            borderRadius: "var(--radius-sm)",
                                            backgroundColor: "var(--surface-tertiary)",
                                            border: "1px solid var(--border-color)",
                                            color: "var(--text-primary)",
                                          }}
                                        >
                                          💬 {item.feedback}
                                        </div>
                                      ) : (
                                        <span style={{ color: "var(--text-tertiary)" }}>–</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Native Card Items */}
                        <div className="mobile-only mobile-grade-items">
                          {group.gradedItems.map((item) => {
                            const num = item.numericGrade;
                            const pillClass =
                              num !== null && num >= 85
                                ? "pill-green"
                                : num !== null && num >= 70
                                ? "pill-blue"
                                : "pill-neutral";

                            return (
                              <div key={item.id} className="mobile-grade-item">
                                <div className="mobile-grade-item-header">
                                  <span className="mobile-grade-name">{item.name}</span>
                                  <span className={`pill ${pillClass}`} style={{ fontWeight: 600, fontSize: "0.85rem", padding: "0.2rem 0.6rem" }}>
                                    {item.grade}
                                  </span>
                                </div>
                                <div className="mobile-grade-meta">
                                  {item.range && <span>Range: {item.range}</span>}
                                  {item.percentage && <span> • {item.percentage}</span>}
                                  {item.weight && <span> • Weight: {item.weight}</span>}
                                </div>
                                {item.feedback && (
                                  <div className="mobile-grade-feedback">
                                    <span style={{ marginRight: "0.35rem" }}>💬</span>
                                    <span>{item.feedback}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
