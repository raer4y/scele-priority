import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  pushSubscriptions,
  sceleConnections,
  sibangkuConnections,
  userPreferences,
  tasks,
  courses,
  exams,
} from "@/lib/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { parseDeviceLabel } from "@/lib/format-date";
import { isInQuietHours } from "@/lib/push/webpush";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const [rows, sceleRows, sibRows, prefRows, activeTasks, userExams] = await Promise.all([
    db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        userAgent: pushSubscriptions.userAgent,
        createdAt: pushSubscriptions.createdAt,
        updatedAt: pushSubscriptions.updatedAt,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, user.id))
      .orderBy(desc(pushSubscriptions.updatedAt)),
    db
      .select({
        status: sceleConnections.status,
        lastSyncedAt: sceleConnections.lastSyncedAt,
      })
      .from(sceleConnections)
      .where(eq(sceleConnections.userId, user.id)),
    db
      .select({
        status: sibangkuConnections.status,
        lastSyncedAt: sibangkuConnections.lastSyncedAt,
      })
      .from(sibangkuConnections)
      .where(eq(sibangkuConnections.userId, user.id)),
    db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, user.id)),
    db
      .select({
        dueAt: tasks.dueAt,
        snoozedUntil: tasks.snoozedUntil,
        courseVisible: courses.visible,
        courseMuted: courses.muted,
      })
      .from(tasks)
      .leftJoin(courses, eq(tasks.courseId, courses.id))
      .where(
        and(
          eq(tasks.userId, user.id),
          eq(tasks.submitted, false),
          eq(tasks.archivedState, "none")
        )
      ),
    db
      .select({ startAt: exams.startAt })
      .from(exams)
      .where(eq(exams.userId, user.id)),
  ]);

  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const upcomingTasksIn7d = activeTasks.filter((t: any) => {
    if (!t.dueAt) return false;
    if (t.courseVisible === false || t.courseMuted === true) return false;
    if (t.snoozedUntil && new Date(t.snoozedUntil).getTime() > now) return false;
    const dueMs = new Date(t.dueAt).getTime();
    return dueMs > now && dueMs - now <= sevenDaysMs;
  }).length;

  const upcomingExamsIn7d = userExams.filter((ex: any) => {
    if (!ex.startAt) return false;
    const startMs = new Date(ex.startAt).getTime();
    return startMs > now && startMs - now <= sevenDaysMs;
  }).length;

  const pref = prefRows[0];
  const quietHoursActiveNow = isInQuietHours(
    pref?.quietHoursEnabled ?? false,
    pref?.quietStart ?? "23:00",
    pref?.quietEnd ?? "07:00",
    user.timezone || "Asia/Jakarta"
  );

  return NextResponse.json({
    devices: rows.map((r: any) => ({
      id: r.id,
      endpoint: r.endpoint,
      label: parseDeviceLabel(r.userAgent),
      provider: r.endpoint?.includes("apple.com")
        ? "Apple Push"
        : r.endpoint?.includes("googleapis.com")
        ? "Google FCM"
        : r.endpoint?.includes("mozilla.com")
        ? "Mozilla Push"
        : "Web Push",
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    diagnostics: {
      deviceCount: rows.length,
      sceleStatus: sceleRows[0]?.status ?? "disconnected",
      lastSceleSync: sceleRows[0]?.lastSyncedAt ?? null,
      sibangkuStatus: sibRows[0]?.status ?? "disconnected",
      lastSibangkuSync: sibRows[0]?.lastSyncedAt ?? null,
      quietHoursActiveNow,
      upcomingTasksIn7d,
      upcomingExamsIn7d,
    },
  });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Missing device id" }, { status: 400 });
    }

    const db = await getDb();
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, user.id)));

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to remove device" }, { status: 500 });
  }
}
