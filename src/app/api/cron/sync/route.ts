import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { sceleConnections, sibangkuConnections, pushSubscriptions } from "@/lib/db/schema";
import { syncUserData } from "@/lib/scele/sync";
import { syncSibangkuForUser } from "@/lib/sibangku/sync";
import { checkAndSendTaskNotifications } from "@/lib/push/notify-tasks";
import { eq } from "drizzle-orm";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  const isVercelCron = Boolean(req.headers.get("x-vercel-cron")) || Boolean(req.headers.get("user-agent")?.includes("vercel-cron"));

  const isAuthorized = (cronSecret && authHeader === `Bearer ${cronSecret}`) || isVercelCron;

  if (!isAuthorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = await getDb();

    // 1. Sync connected SCELE accounts safely per user
    const connections = await db
      .select({ userId: sceleConnections.userId })
      .from(sceleConnections)
      .where(eq(sceleConnections.status, "connected"));

    let syncedCount = 0;
    for (const conn of connections) {
      try {
        const res = await syncUserData(conn.userId);
        if (res.success) syncedCount++;
      } catch (err) {
        console.error(`[Cron Sync] SCELE sync error for user ${conn.userId}:`, err);
      }
    }

    // 2. Sync connected SIBANGKU accounts safely per user
    let sibangkuSynced = 0;
    try {
      const sibConns = await db
        .select({ userId: sibangkuConnections.userId })
        .from(sibangkuConnections)
        .where(eq(sibangkuConnections.status, "connected"));

      for (const sc of sibConns) {
        try {
          const res = await syncSibangkuForUser(sc.userId);
          if (res.success) sibangkuSynced++;
        } catch (err) {
          console.error(`[Cron Sync] SIBANGKU sync error for user ${sc.userId}:`, err);
        }
      }
    } catch (err) {
      console.error("[Cron Sync] SIBANGKU query error:", err);
    }

    // 3. Guaranteed reminder sweep across EVERY user with a registered push device
    // (runs even if SCELE was unreachable or SIBANGKU status is needs_reauth, or user only has manual tasks/exams)
    const subRows = await db
      .selectDistinct({ userId: pushSubscriptions.userId })
      .from(pushSubscriptions);

    let remindersSent = 0;
    for (const row of subRows) {
      try {
        const summary = await checkAndSendTaskNotifications(row.userId);
        remindersSent += summary.sentCount;
      } catch (err) {
        console.error(`[Cron Sync] Reminder sweep failed for user ${row.userId}:`, err);
      }
    }

    const stats = {
      success: true,
      syncedCount,
      sibangkuSynced,
      subscribedUsers: subRows.length,
      remindersSent,
    };
    console.log("[Cron Sync]", stats);

    return NextResponse.json(stats);
  } catch (err) {
    console.error("Cron sync error:", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
