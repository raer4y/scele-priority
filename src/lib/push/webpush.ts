import { setVapidDetails, sendNotification } from "web-push";
import { getDb } from "@/lib/db";
import { pushSubscriptions } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
  "BDN61XXJnTc0IWaGqc-G13Xux1J7kNLMXO1rHPw2Y3bcU_SMZG6TgEvHIHZE3KRw5Lh7dH0OAD_nfVDsvXd1W5E";

export const VAPID_PRIVATE_KEY =
  process.env.VAPID_PRIVATE_KEY ||
  "RsYe-CfBTOdFIUmi13AHO6Cl0WVuAazpQpNaiZLz_aA";

export const VAPID_SUBJECT =
  process.env.VAPID_SUBJECT ||
  "mailto:scelepriority@cs.ui.ac.id";

let vapidConfigured = false;
export function ensureVapidConfigured() {
  if (!vapidConfigured) {
    setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    vapidConfigured = true;
  }
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export interface PushSendResult {
  sent: number;
  failed: number;
  expiredRemoved: number;
  lastError?: string;
}

/**
 * Checks whether the current local time in `timeZone` falls inside quiet hours (e.g. 23:00 - 07:00).
 */
export function isInQuietHours(
  enabled: boolean,
  startHHMM: string,
  endHHMM: string,
  timeZone = "Asia/Jakarta",
  now: Date = new Date()
): boolean {
  if (!enabled) return false;
  const parseMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
  };
  const start = parseMinutes(startHHMM);
  const end = parseMinutes(endHHMM);
  if (start === null || end === null || start === end) return false;

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const h = parseInt(map.hour === "24" ? "0" : map.hour || "0", 10);
    const m = parseInt(map.minute || "0", 10);
    const current = h * 60 + m;

    if (start < end) {
      return current >= start && current < end;
    }
    // Overnight range (e.g. 23:00 to 07:00)
    return current >= start || current < end;
  } catch {
    return false;
  }
}

/**
 * Sends a background web push notification to all active devices registered to a user.
 * Uses strict RFC 8030 Web Push options (compatible with Apple web.push.apple.com, FCM, Mozilla).
 * Automatically cleans up expired/unsubscribed endpoints (HTTP 404 or 410).
 */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<PushSendResult> {
  ensureVapidConfigured();

  const db = await getDb();
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  if (subs.length === 0) {
    return { sent: 0, failed: 0, expiredRemoved: 0 };
  }

  let sent = 0;
  let failed = 0;
  let expiredRemoved = 0;
  let lastError: string | undefined;

  const jsonPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/",
    tag: payload.tag || "scele-push",
    icon: payload.icon || "/icon.png",
    badge: payload.badge || "/icon.png",
  });

  // Strict RFC 8030 Web Push options:
  // NOTE: Do NOT pass raw native `apns-priority` / `apns-push-type` headers here;
  // Apple's web.push.apple.com and Google FCM reject non-standard headers with 400 Bad Request.
  // `urgency: "high"` automatically maps to immediate high-priority delivery on both Apple & Android.
  const pushOptions = {
    TTL: 86400,
    urgency: "high" as const,
  };

  await Promise.allSettled(
    subs.map(async (sub: any) => {
      const pushConfig = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      };

      try {
        await sendNotification(pushConfig, jsonPayload, pushOptions);
        sent++;
      } catch (err: any) {
        failed++;
        const statusCode = err?.statusCode;
        const bodyText = typeof err?.body === "string" ? err.body.slice(0, 160) : err?.message || "Unknown push error";
        lastError = `HTTP ${statusCode || "?"}: ${bodyText}`;
        console.error(`[WebPush] Failed for endpoint ${sub.endpoint?.slice(0, 50)}...:`, lastError);

        // Clean up genuinely expired/revoked endpoints (404 Not Found or 410 Gone)
        if (statusCode === 404 || statusCode === 410) {
          try {
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
            expiredRemoved++;
          } catch {
            // ignore cleanup error
          }
        }
      }
    })
  );

  return { sent, failed, expiredRemoved, lastError };
}
