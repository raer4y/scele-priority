import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { sceleConnections, sibangkuConnections, pushSubscriptions } from "@/lib/db/schema";
import { syncUserData } from "@/lib/scele/sync";
import { syncSibangkuForUser } from "@/lib/sibangku/sync";
import { checkAndSendTaskNotifications, type NotificationBatch } from "@/lib/push/notify-tasks";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SYNC_BUDGET_MS = 28_000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  const isVercelCron = Boolean(req.headers.get("x-vercel-cron")) || Boolean(req.headers.get("user-agent")?.includes("vercel-cron"));

  const isAuthorized = (cronSecret && authHeader === `Bearer ${cronSecret}`) || isVercelCron;

  if (!isAuthorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const startedAt = Date.now();
    const db = await getDb();

    // Load all active connections & push subscribers in parallel
    const [connections, sibConns, subRows] = await Promise.all([
      db
        .select({ userId: sceleConnections.userId })
        .from(sceleConnections)
        .where(eq(sceleConnections.status, "connected")),
      db
        .select({ userId: sibangkuConnections.userId })
        .from(sibangkuConnections)
        .where(eq(sibangkuConnections.status, "connected"))
        .catch((err: unknown) => {
          console.error("[Cron Sync] SIBANGKU query error:", err);
          return [] as { userId: string }[];
        }),
      db
        .selectDistinct({ userId: pushSubscriptions.userId })
        .from(pushSubscriptions),
    ]);

    const batchByUser = new Map<string, NotificationBatch>();
    let syncedCount = 0;
    let sibangkuSynced = 0;
    let syncTimedOut = false;

    // 1 & 2. Run SCELE + SIBANGKU syncs concurrently with strict per-task & overall time budget
    // so the reminder push sweep ALWAYS has plenty of headroom before maxDuration (60s).
    const allSyncTasks = Promise.allSettled([
      ...connections.map(async (conn: { userId: string }) => {
        try {
          const res = await withTimeout(
            syncUserData(conn.userId, { sendPush: false, skipMaterials: true }),
            20_000,
            { success: false, message: "timeout" }
          );
          if (res.success) {
            syncedCount++;
            if (res.notificationBatch) {
              batchByUser.set(conn.userId, res.notificationBatch);
            }
          }
        } catch (err) {
          console.error(`[Cron Sync] SCELE sync error for user ${conn.userId}:`, err);
        }
      }),
      ...sibConns.map(async (sc: { userId: string }) => {
        try {
          const res = await withTimeout(
            syncSibangkuForUser(sc.userId),
            15_000,
            { success: false, message: "timeout" }
          );
          if (res.success) sibangkuSynced++;
        } catch (err) {
          console.error(`[Cron Sync] SIBANGKU sync error for user ${sc.userId}:`, err);
        }
      }),
    ]);

    let budgetTimer: ReturnType<typeof setTimeout>;
    await Promise.race([
      allSyncTasks.finally(() => clearTimeout(budgetTimer)),
      new Promise<void>((resolve) => {
        budgetTimer = setTimeout(() => {
          syncTimedOut = true;
          resolve();
        }, SYNC_BUDGET_MS);
      }),
    ]);

    const syncDurationMs = Date.now() - startedAt;
    const pushStartedAt = Date.now();

    // 3. Guaranteed reminder sweep across EVERY user with a registered push device
    // (runs even if SCELE/SIBANGKU was slow/timed out, or user only has manual tasks/exams)
    let remindersSent = 0;
    await Promise.allSettled(
      subRows.map(async (row: { userId: string }) => {
        try {
          const summary = await checkAndSendTaskNotifications(row.userId, batchByUser.get(row.userId) ?? {});
          remindersSent += summary.sentCount;
        } catch (err) {
          console.error(`[Cron Sync] Reminder sweep failed for user ${row.userId}:`, err);
        }
      })
    );

    const pushDurationMs = Date.now() - pushStartedAt;
    const totalMs = Date.now() - startedAt;

    const stats = {
      success: true,
      syncedCount,
      sceleTotal: connections.length,
      sibangkuSynced,
      sibangkuTotal: sibConns.length,
      subscribedUsers: subRows.length,
      remindersSent,
      syncTimedOut,
      syncDurationMs,
      pushDurationMs,
      totalMs,
    };
    console.log("[Cron Sync]", stats);

    return NextResponse.json(stats);
  } catch (err) {
    console.error("Cron sync error:", err);
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
