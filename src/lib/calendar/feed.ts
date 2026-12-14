import crypto from "crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { calendarFeeds, courses, tasks, users, exams } from "@/lib/db/schema";
import { decryptToken, encryptToken } from "@/lib/crypto/token";
import type { CalendarEvent } from "./ics";

export interface FeedTaskRow {
  id: string;
  title: string;
  dueAt: Date | null;
  archivedState: string;
  submitted: boolean;
  courseName: string;
  timezone: string;
  externalUrl?: string | null;
  courseVisible?: boolean | null;
}

function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function generateFeedToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashFeedToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function feedAad(userId: string): string {
  return `${userId}:calendar-feed`;
}

export function toFeedEvents(rows: FeedTaskRow[], includeExactMeta = false): CalendarEvent[] {
  return rows
    .filter((row): row is FeedTaskRow & { dueAt: Date } =>
      row.dueAt !== null &&
      row.archivedState === "none" &&
      !row.submitted &&
      row.courseVisible !== false,
    )
    .map((row) => {
      const base: CalendarEvent = {
        uid: `${row.id}@scele-priority`,
        title: `Due: ${row.title}`,
        description:
          includeExactMeta && row.externalUrl
            ? `Course: ${row.courseName}\nLink: ${row.externalUrl}`
            : `Course: ${row.courseName}`,
        date: localDate(row.dueAt, row.timezone),
      };
      if (includeExactMeta) {
        base.exactDueAt = row.dueAt;
        if (row.externalUrl) base.url = row.externalUrl;
      }
      return base;
    });
}

export async function saveFeed(userId: string): Promise<string> {
  const token = generateFeedToken();
  const tokenHash = hashFeedToken(token);
  const { encryptedToken, nonce, keyId } = encryptToken(token, feedAad(userId));
  const now = new Date();

  const db = await getDb();
  await db
    .insert(calendarFeeds)
    .values({ userId, tokenHash, encryptedToken, nonce, keyId, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: calendarFeeds.userId,
      set: { tokenHash, encryptedToken, nonce, keyId, updatedAt: now },
    });

  return token;
}

export async function getFeedToken(userId: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(calendarFeeds)
    .where(eq(calendarFeeds.userId, userId));
  const row = rows[0];
  if (!row) return null;
  return decryptToken(row.encryptedToken, row.nonce, feedAad(userId));
}

export async function findFeedUserId(token: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db
    .select({ userId: calendarFeeds.userId })
    .from(calendarFeeds)
    .where(eq(calendarFeeds.tokenHash, hashFeedToken(token)));
  return rows[0]?.userId ?? null;
}

export async function loadFeedRows(userId: string): Promise<FeedTaskRow[]> {
  const db = await getDb();
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      dueAt: tasks.dueAt,
      archivedState: tasks.archivedState,
      submitted: tasks.submitted,
      externalUrl: tasks.externalUrl,
      courseName: courses.name,
      courseVisible: courses.visible,
      timezone: users.timezone,
    })
    .from(tasks)
    .leftJoin(courses, eq(courses.id, tasks.courseId))
    .innerJoin(users, eq(users.id, tasks.userId))
    .where(eq(tasks.userId, userId));

  return rows
    .filter((r: any) => r.courseVisible !== false)
    .map((r: any) => ({
      id: r.id,
      title: r.title,
      dueAt: r.dueAt,
      archivedState: r.archivedState,
      submitted: r.submitted,
      externalUrl: r.externalUrl,
      courseName: r.courseName || "Personal",
      courseVisible: r.courseVisible,
      timezone: r.timezone,
    }));
}

export async function loadExamFeedEvents(userId: string, includeExactMeta = false): Promise<CalendarEvent[]> {
  const db = await getDb();
  const [userRow] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId));
  const timeZone = userRow?.timezone || "Asia/Jakarta";

  const examRows = await db.select().from(exams).where(eq(exams.userId, userId));
  const result: CalendarEvent[] = [];

  for (const ex of examRows) {
    if (!ex.startAt) continue;
    const startAt = new Date(ex.startAt);
    const endAt = ex.endAt ? new Date(ex.endAt) : new Date(startAt.getTime() + 2 * 60 * 60 * 1000);

    const locParts = [
      ex.room ? `Ruang ${ex.room}` : null,
      ex.building || null,
      ex.seat ? `Kursi ${ex.seat}` : null,
    ].filter(Boolean);
    const location = locParts.join(" · ");

    const descParts = [
      `Ujian: ${ex.examType} ${ex.courseName}`,
      location ? `Lokasi: ${location}` : null,
      ex.notes ? `Catatan: ${ex.notes}` : null,
      ex.seatMapUrl ? `Peta: ${ex.seatMapUrl}` : null,
    ].filter(Boolean);

    const ev: CalendarEvent = {
      uid: `exam-${ex.id}@scele-priority`,
      title: `[${ex.examType}] ${ex.courseName}`,
      description: descParts.join("\n"),
      date: localDate(startAt, timeZone),
      location: location || undefined,
    };

    if (includeExactMeta) {
      ev.exactStartAt = startAt;
      ev.exactDueAt = endAt;
      if (ex.seatMapUrl) ev.url = ex.seatMapUrl;
      ev.extraAlarms = [
        {
          trigger: "-P3D",
          description: `3 hari lagi ujian ${ex.courseName} — yuk mulai review materi!`,
        },
      ];
    }

    result.push(ev);
  }

  return result;
}
