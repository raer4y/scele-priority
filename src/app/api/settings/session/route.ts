import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, revokeSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import { eq, and, ne } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const formData = await req.formData();
  const action = formData.get("action") as string;
  const db = await getDb();

  if (action === "revoke") {
    const targetSessionId = formData.get("sessionId") as string;
    if (targetSessionId && targetSessionId !== user.sessionId) {
      await db
        .delete(sessions)
        .where(and(eq(sessions.id, targetSessionId), eq(sessions.userId, user.id)));
    }
  } else if (action === "revoke_all") {
    // Revoke all other sessions except current
    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  }

  return NextResponse.redirect(new URL("/settings?success=Sessions updated", req.url), 303);
}
