import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { courses, gradesCache, sceleConnections } from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/token";
import { SceleClient } from "@/lib/scele/client";
import Navigation from "@/components/Navigation";
import { redirect, notFound } from "next/navigation";
import { eq, and } from "drizzle-orm";
import Link from "next/link";
import RefreshGradesButton from "@/components/RefreshGradesButton";
import { cleanCourseName } from "@/lib/course-name";

interface CourseGradesPageProps {
  params: Promise<{ course: string }>;
  searchParams: Promise<{ refresh?: string; showAll?: string }>;
}

export default async function CourseGradesPage({ params, searchParams }: CourseGradesPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolvedParams = await params;
  const courseId = resolvedParams.course;
  const resolvedSearchParams = await searchParams;
  const forceRefresh = resolvedSearchParams.refresh === "true";

  const db = await getDb();

  // 1. Authorize: Check if course belongs to logged-in user
  const courseList = await db
    .select()
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.userId, user.id)));

  if (courseList.length === 0) {
    notFound(); // 404 if not found or unauthorized
  }

  const course = courseList[0];

  // 2. Check connection for fetching live grades
  const connList = await db
    .select()
    .from(sceleConnections)
    .where(eq(sceleConnections.userId, user.id));
  const connection = connList[0];

  let cachedGrade = await db
    .select()
    .from(gradesCache)
    .where(and(eq(gradesCache.userId, user.id), eq(gradesCache.courseId, course.id)));

  const now = Date.now();
  const cacheAge = cachedGrade[0]?.fetchedAt ? now - new Date(cachedGrade[0].fetchedAt).getTime() : 999999999;
  const isCacheStale = cacheAge > 15 * 60 * 1000; // 15 minutes cache limit

  let gradeItems: any[] = [];
  let errorMsg = "";

  // If cache is stale or user clicked Refresh, fetch from SCELE
  if ((isCacheStale || forceRefresh) && connection && connection.status === "connected") {
    try {
      const token = decryptToken(connection.encryptedToken, connection.nonce, user.id);
      const client = new SceleClient(token);
      const res = await client.getUserGradeItems(course.moodleCourseId, connection.moodleUserId);

      if (res.success && res.data && res.data.usergrades.length > 0) {
        gradeItems = res.data.usergrades[0].gradeitems;
        await db
          .insert(gradesCache)
          .values({
            id: cachedGrade[0]?.id || crypto.randomUUID(),
            userId: user.id,
            courseId: course.id,
            payload: gradeItems,
            fetchedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [gradesCache.userId, gradesCache.courseId],
            set: {
              payload: gradeItems,
              fetchedAt: new Date(),
            },
          });
        cachedGrade = await db
          .select()
          .from(gradesCache)
          .where(and(eq(gradesCache.userId, user.id), eq(gradesCache.courseId, course.id)));
      } else {
        errorMsg = res.error || "Could not retrieve grade breakdown from SCELE.";
      }
    } catch (err: any) {
      errorMsg = "Failed to communicate with SCELE.";
    }
  }

  // If we have cached grade items, use them
  if (gradeItems.length === 0 && cachedGrade.length > 0 && Array.isArray(cachedGrade[0].payload)) {
    gradeItems = cachedGrade[0].payload;
  }

  function hasMark(val: string | null | undefined): boolean {
    if (!val) return false;
    const t = val.trim();
    return t !== "" && t !== "-" && t !== "–" && t !== "—" && t.toLowerCase() !== "null";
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

  const showAll = resolvedSearchParams.showAll === "true";
  const displayedItems = showAll
    ? gradeItems
    : gradeItems.filter((item) => hasMark(item.gradeformatted) || item.itemtype === "course");

  const lastUpdatedFormatted = cachedGrade[0]?.fetchedAt
    ? new Date(cachedGrade[0].fetchedAt).toLocaleString("en-US", { timeZone: user.timezone })
    : "Never";

  return (
    <div>
      <Navigation />

      <main className="app-container">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "1rem", marginBottom: "1.5rem" }}>
          <div>
            <Link href="/grades" className="muted" style={{ display: "inline-block", marginBottom: "0.25rem" }}>
              ← Grades Overview
            </Link>
            <h1>{cleanCourseName(course.name)}</h1>
            <p className="muted" style={{ margin: 0 }}>
              Last updated: <strong>{lastUpdatedFormatted}</strong>
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <Link
              href={showAll ? `/grades/${course.id}` : `/grades/${course.id}?showAll=true`}
              className="btn btn-ghost"
              style={{ fontSize: "0.85rem" }}
            >
              {showAll ? "Filter to graded only" : "Show all items"}
            </Link>
            <RefreshGradesButton courseId={course.id} label="Refresh" />
          </div>
        </div>

        {errorMsg && <p className="error">{errorMsg}</p>}

        {displayedItems.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              {gradeItems.length > 0
                ? "No graded items yet for this course. Click 'Show all items' to see ungraded entries."
                : "No grade items found or SCELE returned an empty report."}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="table-container desktop-only">
              <table>
                <thead>
                  <tr>
                    <th>Grade Item</th>
                    <th style={{ whiteSpace: "nowrap" }}>Grade</th>
                    <th style={{ whiteSpace: "nowrap" }}>Range</th>
                    <th style={{ whiteSpace: "nowrap" }}>Percentage</th>
                    <th style={{ whiteSpace: "nowrap" }}>Weight</th>
                    <th>Feedback</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedItems.map((item, idx) => {
                    const name = item.itemname || (item.itemtype === "course" ? "Course total" : "Item");
                    const gradeVal = item.gradeformatted ?? "–";
                    const range = item.grademin !== null && item.grademax !== null
                      ? `${item.grademin}–${item.grademax}`
                      : "–";
                    const percentage = item.percentageformatted ?? "–";
                    const weight = item.weightformatted ?? "–";
                    const feedbackText = cleanFeedback(item.feedback);
                    const isTotal = item.itemtype === "course";

                    return (
                      <tr key={idx} style={isTotal ? { backgroundColor: "var(--surface-tertiary)", fontWeight: 600 } : undefined}>
                        <td>
                          {isTotal ? (
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                              <span>{name}</span>
                              <span className="pill pill-neutral">Course Total</span>
                            </div>
                          ) : (
                            name
                          )}
                        </td>
                        <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{gradeVal}</td>
                        <td style={{ color: "var(--text-secondary)", whiteSpace: "nowrap" }}>{range}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{percentage}</td>
                        <td style={{ color: "var(--text-secondary)", whiteSpace: "nowrap" }}>{weight}</td>
                        <td style={{ minWidth: "14rem", fontSize: "0.85rem" }}>
                          {feedbackText ? (
                            <div
                              style={{
                                padding: "0.35rem 0.6rem",
                                borderRadius: "var(--radius-sm)",
                                backgroundColor: "var(--surface-tertiary)",
                                border: "1px solid var(--border-color)",
                              }}
                            >
                              💬 {feedbackText}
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

            {/* Mobile Native Card View */}
            <div className="mobile-only mobile-grade-items">
              {displayedItems.map((item, idx) => {
                const name = item.itemname || (item.itemtype === "course" ? "Course total" : "Item");
                const gradeVal = item.gradeformatted ?? "–";
                const range = item.grademin !== null && item.grademax !== null
                  ? `${item.grademin}–${item.grademax}`
                  : null;
                const percentage = item.percentageformatted ?? null;
                const weight = item.weightformatted ?? null;
                const feedbackText = cleanFeedback(item.feedback);
                const isTotal = item.itemtype === "course";

                return (
                  <div key={idx} className={`mobile-grade-item ${isTotal ? "mobile-grade-total-card" : ""}`}>
                    <div className="mobile-grade-item-header">
                      <span className="mobile-grade-name">{name}</span>
                      <span className={`pill ${isTotal ? "pill-blue" : "pill-green"}`} style={{ fontWeight: 600, fontSize: "0.85rem", padding: "0.2rem 0.6rem" }}>
                        {gradeVal}
                      </span>
                    </div>
                    {(range || percentage || weight) && (
                      <div className="mobile-grade-meta">
                        {range && <span>Range: {range}</span>}
                        {percentage && <span> • {percentage}</span>}
                        {weight && <span> • Weight: {weight}</span>}
                      </div>
                    )}
                    {feedbackText && (
                      <div className="mobile-grade-feedback">
                        <span style={{ marginRight: "0.35rem" }}>💬</span>
                        <span>{feedbackText}</span>
                      </div>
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
