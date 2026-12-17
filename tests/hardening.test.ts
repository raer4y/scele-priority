import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users, courses, tasks } from "@/lib/db/schema";
import { getCurrentUser, signSessionToken } from "@/lib/auth/session";
import { generateRecoveryCodes, hashRecoveryCode } from "@/lib/auth/password";
import { safeReturnTo } from "@/lib/safe-redirect";
import { GET as cronGet } from "@/app/api/cron/sync/route";
import { POST as taskActionPost } from "@/app/api/tasks/action/route";

vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  getCurrentUser: vi.fn(),
}));

const DAY_MS = 24 * 60 * 60 * 1000;

describe("safeReturnTo", () => {
  it.each([
    ["/courses", "/courses"],
    ["/settings?success=ok", "/settings?success=ok"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["/\t/evil.example", "/"],
    ["/\n/evil.example", "/"],
    ["https://evil.example", "/"],
    ["", "/"],
  ])("maps returnTo %j to %j", (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });

  it("falls back to / when the value is missing", () => {
    expect(safeReturnTo(null)).toBe("/");
  });
});

describe("cron sync fails closed", () => {
  it("rejects every request when CRON_SECRET is unset", async () => {
    const previous = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    try {
      for (const authorization of [undefined, "Bearer undefined", "Bearer "]) {
        const headers: Record<string, string> = {};
        if (authorization !== undefined) headers.authorization = authorization;
        const res = await cronGet(new NextRequest("http://localhost/api/cron/sync", { headers }));
        expect(res.status).toBe(401);
      }
    } finally {
      if (previous !== undefined) process.env.CRON_SECRET = previous;
    }
  });

  it("rejects a wrong bearer token when CRON_SECRET is set", async () => {
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "cron-secret-for-tests";
    try {
      const res = await cronGet(
        new NextRequest("http://localhost/api/cron/sync", {
          headers: { authorization: "Bearer not-the-secret" },
        })
      );
      expect(res.status).toBe(401);
    } finally {
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    }
  });
});

describe("task actions", () => {
  let userId: string;
  let taskId: string;

  beforeAll(async () => {
    const db = await getDb();
    userId = crypto.randomUUID();
    const courseId = crypto.randomUUID();
    taskId = crypto.randomUUID();
    await db.insert(users).values({
      id: userId,
      username: `task_${userId.slice(0, 8)}`,
      passwordHash: "not-used",
    });
    await db.insert(courses).values({ id: courseId, userId, moodleCourseId: 7001, name: "Hardening" });
    await db.insert(tasks).values({
      id: taskId,
      userId,
      courseId,
      moodleRef: "assign:7001",
      title: "Snooze target",
    });
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: userId,
      username: "task_user",
      timezone: "Asia/Jakarta",
      sessionId: "unused",
    });
  }, 30000);

  afterAll(async () => {
    const db = await getDb();
    await db.delete(users).where(eq(users.id, userId));
  });

  function taskRequest(fields: Record<string, string>) {
    const body = new FormData();
    body.append("taskId", taskId);
    for (const [key, value] of Object.entries(fields)) body.append(key, value);
    return new NextRequest("http://localhost/api/tasks/action", { method: "POST", body });
  }

  async function snoozedUntilOf() {
    const db = await getDb();
    const [row] = await db.select().from(tasks).where(eq(tasks.id, taskId));
    return row.snoozedUntil;
  }

  it("ignores snooze lengths outside 1 to 30 days", async () => {
    for (const days of ["0", "31", "400", "abc"]) {
      await taskActionPost(taskRequest({ action: "snooze", days }));
    }
    expect(await snoozedUntilOf()).toBeNull();
  });

  it("stores a valid snooze length", async () => {
    const before = Date.now();
    await taskActionPost(taskRequest({ action: "snooze", days: "3" }));
    const snoozedUntil = await snoozedUntilOf();
    expect(snoozedUntil).not.toBeNull();
    expect(Math.abs(snoozedUntil!.getTime() - (before + 3 * DAY_MS))).toBeLessThan(60_000);
  });

  it("redirects only to same-origin paths", async () => {
    const safe = await taskActionPost(taskRequest({ action: "pin", returnTo: "/courses" }));
    expect(safe.headers.get("location")).toBe("http://localhost/courses");

    const protocolRelative = await taskActionPost(
      taskRequest({ action: "pin", returnTo: "//evil.example/x" })
    );
    expect(protocolRelative.headers.get("location")).toBe("http://localhost/");

    const tabbed = await taskActionPost(taskRequest({ action: "pin", returnTo: "/\t/evil.example" }));
    expect(tabbed.headers.get("location")).toBe("http://localhost/");
  });
});

describe("recovery codes", () => {
  it("issues 8 unique 64-bit codes in four groups of four hex digits", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    }
  });

  it("hashes a code the same way regardless of dashes, case, or spaces", () => {
    expect(hashRecoveryCode(" a1b2-c3d4 ")).toBe(hashRecoveryCode("A1B2C3D4"));
  });
});

describe("session signing", () => {
  it("refuses to sign session tokens in production without AUTH_SECRET", async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    const originalSecret = env.AUTH_SECRET;
    env.NODE_ENV = "production";
    delete env.AUTH_SECRET;
    try {
      await expect(
        signSessionToken("session-id", new Date(Date.now() + 60_000))
      ).rejects.toThrow("AUTH_SECRET is not set");
    } finally {
      env.NODE_ENV = originalNodeEnv;
      if (originalSecret !== undefined) env.AUTH_SECRET = originalSecret;
    }
  });
});
