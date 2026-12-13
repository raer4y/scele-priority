import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { pushSubscriptions } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import crypto from "crypto";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const sub = body.subscription;

    if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
      return NextResponse.json({ error: "Invalid subscription payload" }, { status: 400 });
    }

    const db = await getDb();
    const userAgent = req.headers.get("user-agent") || null;

    // Check if subscription with this endpoint already exists for user
    const existing = await db
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.endpoint, sub.endpoint)));

    if (existing.length > 0) {
      // Update keys & userAgent
      await db
        .update(pushSubscriptions)
        .set({
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
          userAgent: userAgent,
          updatedAt: new Date(),
        })
        .where(eq(pushSubscriptions.id, existing[0].id));
    } else {
      // Insert new device subscription
      await db.insert(pushSubscriptions).values({
        id: crypto.randomUUID(),
        userId: user.id,
        endpoint: sub.endpoint,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: userAgent,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Failed to save push subscription:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
