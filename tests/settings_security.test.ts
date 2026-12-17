import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { eq, and } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users, sessions, courses, recoveryCodes, auditLog } from "@/lib/db/schema";
import { getCurrentUser, type SessionUser } from "@/lib/auth/session";
import {
  verifyPassword,
  hashPassword,
  hashRecoveryCode,
  NEW_RECOVERY_CODES_COOKIE,
} from "@/lib/auth/password";
import { POST as securityPost } from "@/app/api/settings/security/route";
import { POST as timezonePost } from "@/app/api/settings/timezone/route";

vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  getCurrentUser: vi.fn(),
}));

vi.mock("@/lib/auth/password", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/password")>()),
  isPasswordPwned: vi.fn(async () => false),
}));

const mockedGetCurrentUser = vi.mocked(getCurrentUser);

const PASSWORD = "current-passphrase-2026";
const NEW_PASSWORD = "a-brand-new-passphrase-2026";
const createdUserIds: string[] = [];

function sessionUserFor(userId: string, sessionId: string): SessionUser {
  return { id: userId, username: "tester", timezone: "Asia/Jakarta", sessionId };
}

function formRequest(path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return new NextRequest(`http://localhost${path}`, { method: "POST", body });
}

function setCookieFor(res: Response, name: string) {
  return res.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`));
}

async function createAccount(password = PASSWORD) {
  const db = await getDb();
  const id = crypto.randomUUID();
  createdUserIds.push(id);
  await db.insert(users).values({
    id,
    username: `sec_${id.slice(0, 8)}`,
    passwordHash: await hashPassword(password),
  });
  return id;
}

async function createSessionRow(userId: string) {
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.insert(sessions).values({
    id,
    userId,
    rememberMe: false,
    expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
  });
  return id;
}

beforeAll(async () => {
  await getDb();
}, 30000);

afterAll(async () => {
  const db = await getDb();
  for (const id of createdUserIds) {
    await db.delete(users).where(eq(users.id, id));
  }
});

describe("Settings security actions", () => {
  it("change_password keeps the account and signs out only other sessions", async () => {
    const userId = await createAccount();
    const currentSession = await createSessionRow(userId);
    await createSessionRow(userId);
    const db = await getDb();
    await db.insert(courses).values({
      id: crypto.randomUUID(),
      userId,
      moodleCourseId: 4242,
      name: "Kept course",
    });
    mockedGetCurrentUser.mockResolvedValue(sessionUserFor(userId, currentSession));

    const res = await securityPost(
      formRequest("/api/settings/security", {
        action: "change_password",
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      })
    );

    expect(res.headers.get("location")).toContain("/settings?success=");

    const [row] = await db.select().from(users).where(eq(users.id, userId));
    expect(row).toBeDefined();
    expect(await verifyPassword(row.passwordHash, NEW_PASSWORD)).toBe(true);
    expect(await verifyPassword(row.passwordHash, PASSWORD)).toBe(false);

    const remainingSessions = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    expect(remainingSessions.map((s: { id: string }) => s.id)).toEqual([currentSession]);

    const keptCourses = await db.select().from(courses).where(eq(courses.userId, userId));
    expect(keptCourses).toHaveLength(1);

    const audit = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, userId), eq(auditLog.action, "password_change")));
    expect(audit).toHaveLength(1);
  });

  it("change_password with the wrong current password changes nothing", async () => {
    const userId = await createAccount();
    const currentSession = await createSessionRow(userId);
    await createSessionRow(userId);
    mockedGetCurrentUser.mockResolvedValue(sessionUserFor(userId, currentSession));
    const db = await getDb();
    const [before] = await db.select().from(users).where(eq(users.id, userId));

    const res = await securityPost(
      formRequest("/api/settings/security", {
        action: "change_password",
        currentPassword: "wrong-passphrase-2026",
        newPassword: NEW_PASSWORD,
      })
    );

    expect(res.headers.get("location")).toContain("error=");
    const [after] = await db.select().from(users).where(eq(users.id, userId));
    expect(after.passwordHash).toBe(before.passwordHash);
    const remainingSessions = await db.select().from(sessions).where(eq(sessions.userId, userId));
    expect(remainingSessions).toHaveLength(2);
  });

  it("regenerate_codes keeps codes out of the URL and stores only their hashes", async () => {
    const userId = await createAccount();
    const currentSession = await createSessionRow(userId);
    mockedGetCurrentUser.mockResolvedValue(sessionUserFor(userId, currentSession));
    const db = await getDb();
    const legacyHash = hashRecoveryCode("A1B2C3D4");
    await db.insert(recoveryCodes).values({
      id: crypto.randomUUID(),
      userId,
      codeHash: legacyHash,
      createdAt: new Date(),
    });

    const res = await securityPost(
      formRequest("/api/settings/security", { action: "regenerate_codes", password: PASSWORD })
    );

    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/settings?success=");
    expect(location).not.toMatch(/[0-9A-F]{4}-[0-9A-F]{4}/);

    const cookie = setCookieFor(res, NEW_RECOVERY_CODES_COOKIE);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Max-Age=600/i);

    const value = decodeURIComponent(
      cookie!.split(";")[0].slice(NEW_RECOVERY_CODES_COOKIE.length + 1)
    );
    const codes = value.split(" ");
    expect(codes).toHaveLength(8);
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    }

    const stored = await db
      .select({ codeHash: recoveryCodes.codeHash })
      .from(recoveryCodes)
      .where(eq(recoveryCodes.userId, userId));
    expect(stored.map((r: { codeHash: string }) => r.codeHash).sort()).toEqual(
      codes.map((code) => hashRecoveryCode(code)).sort()
    );
    expect(stored.map((r: { codeHash: string }) => r.codeHash)).not.toContain(legacyHash);
  });

  it("dismiss_new_codes clears the codes cookie", async () => {
    const userId = await createAccount();
    const currentSession = await createSessionRow(userId);
    mockedGetCurrentUser.mockResolvedValue(sessionUserFor(userId, currentSession));

    const res = await securityPost(formRequest("/api/settings/security", { action: "dismiss_new_codes" }));

    const cookie = setCookieFor(res, NEW_RECOVERY_CODES_COOKIE);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });

  it("redirects anonymous requests to login without changing anything", async () => {
    mockedGetCurrentUser.mockResolvedValue(null);

    const res = await securityPost(
      formRequest("/api/settings/security", {
        action: "change_password",
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      })
    );

    expect(res.headers.get("location")).toBe("http://localhost/login");
  });
});

describe("Timezone setting", () => {
  it("accepts only supported time zones", async () => {
    const userId = await createAccount();
    const currentSession = await createSessionRow(userId);
    mockedGetCurrentUser.mockResolvedValue(sessionUserFor(userId, currentSession));
    const db = await getDb();

    const rejected = await timezonePost(formRequest("/api/settings/timezone", { timezone: "Europe/London" }));
    expect(rejected.headers.get("location")).toContain("error=");
    const [afterReject] = await db
      .select({ timezone: users.timezone })
      .from(users)
      .where(eq(users.id, userId));
    expect(afterReject.timezone).toBe("Asia/Jakarta");

    const accepted = await timezonePost(formRequest("/api/settings/timezone", { timezone: "Asia/Makassar" }));
    expect(accepted.headers.get("location")).toContain("success=");
    const [afterAccept] = await db
      .select({ timezone: users.timezone })
      .from(users)
      .where(eq(users.id, userId));
    expect(afterAccept.timezone).toBe("Asia/Makassar");
  });
});
