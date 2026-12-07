import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, logAuditEvent } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { sceleConnections, courses, tasks, gradesCache } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const formData = await req.formData();
  const purgeData = formData.get("purgeData") === "true";

  try {
    const db = await getDb();

    // Delete token and connection
    await db.delete(sceleConnections).where(eq(sceleConnections.userId, user.id));

    if (purgeData) {
      await db.delete(tasks).where(eq(tasks.userId, user.id));
      await db.delete(gradesCache).where(eq(gradesCache.userId, user.id));
      await db.delete(courses).where(eq(courses.userId, user.id));
    }

    await logAuditEvent(
      user.id,
      "key_removal",
      `Disconnected SCELE key (cached data purged: ${purgeData})`,
      req.headers.get("x-forwarded-for") || undefined
    );

    return NextResponse.redirect(
      new URL("/settings?success=SCELE disconnected successfully.", req.url),
      303
    );
  } catch (err) {
    console.error("Disconnect error:", err);
    return NextResponse.redirect(
      new URL("/settings?error=Failed to disconnect SCELE.", req.url),
      303
    );
  }
}
