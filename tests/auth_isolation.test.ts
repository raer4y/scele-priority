import { describe, it, expect, beforeAll } from "vitest";
import { getDb } from "@/lib/db";
import { users, courses, tasks, gradesCache, sceleConnections } from "@/lib/db/schema";
import { authorizeUserResource } from "@/lib/auth/authorize";
import { eq, and } from "drizzle-orm";
import crypto from "crypto";

describe("Cross-User Authorization Isolation", () => {
  const userAId = "user-A-uuid";
  const userBId = "user-B-uuid";

  let courseAId: string;
  let taskAId: string;
  let gradeAId: string;
  let connAId: string;

  beforeAll(async () => {
    process.env.TOKEN_ENCRYPTION_KEY = "c4a5b6d7e8f90123456789abcdef0123456789abcdef0123456789abcdef0123";
    const db = await getDb();

    // Ensure clean state for test users
    await db.delete(users).where(eq(users.id, userAId));
    await db.delete(users).where(eq(users.id, userBId));

    // Create user A and user B
    await db.insert(users).values([
      { id: userAId, username: "user_a", passwordHash: "dummyhashA" },
      { id: userBId, username: "user_b", passwordHash: "dummyhashB" },
    ]);

    // Create resources belonging to user A
    courseAId = crypto.randomUUID();
    await db.insert(courses).values({
      id: courseAId,
      userId: userAId,
      moodleCourseId: 99901,
      name: "User A Private Course",
    });

    taskAId = crypto.randomUUID();
    await db.insert(tasks).values({
      id: taskAId,
      userId: userAId,
      courseId: courseAId,
      moodleRef: "assign:99901",
      title: "User A Assignment",
    });

    gradeAId = crypto.randomUUID();
    await db.insert(gradesCache).values({
      id: gradeAId,
      userId: userAId,
      courseId: courseAId,
      courseTotal: "95.0",
      payload: { grade: "95.0" },
    });

    connAId = crypto.randomUUID();
    await db.insert(sceleConnections).values({
      id: connAId,
      userId: userAId,
      moodleUserId: 123,
      encryptedToken: "dummyEncrypted",
      nonce: "dummyNonce",
      keyId: "v1",
      status: "connected",
    });
  });

  it("allows user A to authorize their own course, task, grade, and connection", async () => {
    expect(await authorizeUserResource(userAId, "course", courseAId)).toBe(true);
    expect(await authorizeUserResource(userAId, "task", taskAId)).toBe(true);
    expect(await authorizeUserResource(userAId, "grade", gradeAId)).toBe(true);
    expect(await authorizeUserResource(userAId, "connection", connAId)).toBe(true);
  });

  it("DENIES user B from accessing user A's course, task, grade, or connection", async () => {
    // User B attempts to access User A's resources
    expect(await authorizeUserResource(userBId, "course", courseAId)).toBe(false);
    expect(await authorizeUserResource(userBId, "task", taskAId)).toBe(false);
    expect(await authorizeUserResource(userBId, "grade", gradeAId)).toBe(false);
    expect(await authorizeUserResource(userBId, "connection", connAId)).toBe(false);
  });

  it("direct database query filtered by user B returns 0 rows for user A's tasks", async () => {
    const db = await getDb();
    const rows = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskAId), eq(tasks.userId, userBId)));

    expect(rows.length).toBe(0);
  });
});
