import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { sessions, users, auditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import crypto from "crypto";

const SESSION_COOKIE_NAME = "scele_session";

function getAuthSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET is not set");
    }
    return new TextEncoder().encode("default_auth_secret_for_local_development_only");
  }
  return new TextEncoder().encode(secret);
}

export interface SessionUser {
  id: string;
  username: string;
  timezone: string;
  sessionId: string;
}

/**
 * Creates a database session and returns cookie options.
 * If rememberMe is true: 30-day sliding session with 90-day absolute cap.
 * If false: 12-hour absolute session.
 */
export async function createSession(
  userId: string,
  rememberMe: boolean,
  userAgent?: string,
  ipAddress?: string
): Promise<{ sessionId: string; expiresAt: Date }> {
  const db = await getDb();
  const sessionId = crypto.randomUUID();

  const now = new Date();
  const durationHours = rememberMe ? 24 * 30 : 12; // 30 days or 12 hours
  const expiresAt = new Date(now.getTime() + durationHours * 60 * 60 * 1000);

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    userAgent: userAgent || null,
    ipAddress: ipAddress || null,
    rememberMe,
    expiresAt,
    createdAt: now,
    lastSeenAt: now,
  });

  return { sessionId, expiresAt };
}

/**
 * Sign session token into JWT for the cookie
 */
export async function signSessionToken(sessionId: string, expiresAt: Date): Promise<string> {
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(getAuthSecret());
}

/**
 * Verifies session from cookie, updates sliding window if rememberMe is enabled,
 * and returns the authenticated user or null.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const verified = await jwtVerify(token, getAuthSecret());
    const sessionId = verified.payload.sid as string;
    if (!sessionId) return null;

    const db = await getDb();
    const sessionList = await db
      .select({
        sessionId: sessions.id,
        userId: sessions.userId,
        expiresAt: sessions.expiresAt,
        rememberMe: sessions.rememberMe,
        createdAt: sessions.createdAt,
        username: users.username,
        timezone: users.timezone,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.id, sessionId));

    if (sessionList.length === 0) return null;
    const session = sessionList[0];

    const now = new Date();
    if (session.expiresAt < now) {
      // Expired session
      await db.delete(sessions).where(eq(sessions.id, sessionId));
      return null;
    }

    // Sliding window for rememberMe (capped at 90 days absolute)
    if (session.rememberMe) {
      const maxCap = new Date(new Date(session.createdAt).getTime() + 90 * 24 * 60 * 60 * 1000);
      const newExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const effectiveExpiry = newExpiry > maxCap ? maxCap : newExpiry;

      await db
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt: effectiveExpiry })
        .where(eq(sessions.id, sessionId));
    } else {
      await db
        .update(sessions)
        .set({ lastSeenAt: now })
        .where(eq(sessions.id, sessionId));
    }

    return {
      id: session.userId,
      username: session.username,
      timezone: session.timezone,
      sessionId: session.sessionId,
    };
  } catch (err) {
    return null;
  }
}

/**
 * Revokes a specific session
 */
export async function revokeSession(sessionId: string): Promise<void> {
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/**
 * Revokes all sessions for a user (e.g. after password reset)
 */
export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * Log an audit event
 */
export async function logAuditEvent(userId: string, action: string, details?: string, ipAddress?: string): Promise<void> {
  const db = await getDb();
  await db.insert(auditLog).values({
    id: crypto.randomUUID(),
    userId,
    action,
    details: details || null,
    ipAddress: ipAddress || null,
    createdAt: new Date(),
  });
}
