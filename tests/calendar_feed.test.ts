import { describe, it, expect, beforeAll } from "vitest";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { users, courses, tasks } from "@/lib/db/schema";
import { findFeedUserId, getFeedToken, loadFeedRows, saveFeed, toFeedEvents } from "@/lib/calendar/feed";
import { buildCalendar } from "@/lib/calendar/ics";

describe("Calendar feed storage", () => {
  beforeAll(() => {
    process.env.TOKEN_ENCRYPTION_KEY = "c4a5b6d7e8f90123456789abcdef0123456789abcdef0123456789abcdef0123";
    process.env.TOKEN_ENCRYPTION_KEY_ID = "v1";
  });

  it("serves only open tasks from visible courses and replaces the link on regenerate", async () => {
    const db = await getDb();
    const userId = crypto.randomUUID();
    const openCourseId = crypto.randomUUID();
    const hiddenCourseId = crypto.randomUUID();
    const due = new Date("2026-10-20T10:00:00Z");

    await db.insert(users).values({
      id: userId,
      username: `feed_${Date.now()}`,
      passwordHash: "not-used",
    });
    await db.insert(courses).values([
      { id: openCourseId, userId, moodleCourseId: 1, name: "Math", visible: true },
      { id: hiddenCourseId, userId, moodleCourseId: 2, name: "Hidden", visible: false },
    ]);
    await db.insert(tasks).values([
      { id: crypto.randomUUID(), userId, courseId: openCourseId, moodleRef: "assign:1", title: "Open task", dueAt: due },
      { id: crypto.randomUUID(), userId, courseId: openCourseId, moodleRef: "assign:2", title: "Submitted task", dueAt: due, submitted: true },
      { id: crypto.randomUUID(), userId, courseId: openCourseId, moodleRef: "assign:3", title: "Archived task", dueAt: due, archivedState: "manual" },
      { id: crypto.randomUUID(), userId, courseId: openCourseId, moodleRef: "assign:4", title: "Undated task", dueAt: null },
      { id: crypto.randomUUID(), userId, courseId: hiddenCourseId, moodleRef: "assign:5", title: "Hidden course task", dueAt: due },
    ]);

    try {
      const firstToken = await saveFeed(userId);
      expect(await findFeedUserId(firstToken)).toBe(userId);
      expect(await getFeedToken(userId)).toBe(firstToken);

      const events = toFeedEvents(await loadFeedRows(userId));
      expect(events.map((e) => e.title)).toEqual(["Due: Open task"]);

      const ics = buildCalendar(events, new Date("2026-10-01T00:00:00Z"));
      expect(ics).toContain("SUMMARY:Due: Open task\r\n");
      expect(ics).toContain("DESCRIPTION:Course: Math\r\n");

      const secondToken = await saveFeed(userId);
      expect(secondToken).not.toBe(firstToken);
      expect(await findFeedUserId(firstToken)).toBeNull();
      expect(await findFeedUserId(secondToken)).toBe(userId);
      expect(await getFeedToken(userId)).toBe(secondToken);
    } finally {
      await db.delete(users).where(eq(users.id, userId));
    }
  });
});
