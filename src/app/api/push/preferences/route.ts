import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { userPreferences } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const [pref] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, user.id));

  return NextResponse.json({
    preferences: {
      notifyNewTasks: pref?.notifyNewTasks ?? true,
      notifyReminders: pref?.notifyReminders ?? true,
      notifyDeadlineChanges: pref?.notifyDeadlineChanges ?? true,
      notifyNewGrades: pref?.notifyNewGrades ?? true,
      notifyAnnouncements: pref?.notifyAnnouncements ?? true,
      quietHoursEnabled: pref?.quietHoursEnabled ?? false,
      quietStart: pref?.quietStart ?? "23:00",
      quietEnd: pref?.quietEnd ?? "07:00",
      calendarExactTime: pref?.calendarExactTime ?? false,
    },
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const update: Record<string, any> = { updatedAt: new Date() };

    if (typeof body.notifyNewTasks === "boolean") update.notifyNewTasks = body.notifyNewTasks;
    if (typeof body.notifyReminders === "boolean") update.notifyReminders = body.notifyReminders;
    if (typeof body.notifyDeadlineChanges === "boolean") update.notifyDeadlineChanges = body.notifyDeadlineChanges;
    if (typeof body.notifyNewGrades === "boolean") update.notifyNewGrades = body.notifyNewGrades;
    if (typeof body.notifyAnnouncements === "boolean") update.notifyAnnouncements = body.notifyAnnouncements;
    if (typeof body.quietHoursEnabled === "boolean") update.quietHoursEnabled = body.quietHoursEnabled;
    if (typeof body.calendarExactTime === "boolean") update.calendarExactTime = body.calendarExactTime;
    if (typeof body.quietStart === "string" && HHMM_RE.test(body.quietStart)) update.quietStart = body.quietStart;
    if (typeof body.quietEnd === "string" && HHMM_RE.test(body.quietEnd)) update.quietEnd = body.quietEnd;

    const db = await getDb();
    await db
      .insert(userPreferences)
      .values({
        userId: user.id,
        ...update,
      })
      .onConflictDoUpdate({
        target: [userPreferences.userId],
        set: update,
      });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Failed to save notification preferences:", err);
    return NextResponse.json({ error: "Failed to save preferences" }, { status: 500 });
  }
}
