import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { tasks, courses } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import crypto from "crypto";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 200) {
      return NextResponse.json({ error: "Judul tugas wajib diisi (maks 200 karakter)." }, { status: 400 });
    }

    const db = await getDb();

    // Validate optional courseId belongs to user
    let courseId: string | null = null;
    if (typeof body.courseId === "string" && body.courseId.trim().length > 0) {
      const [found] = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, body.courseId), eq(courses.userId, user.id)));
      if (found) courseId = found.id;
    }

    // Parse optional dueAt
    let dueAt: Date | null = null;
    if (typeof body.dueAt === "string" && body.dueAt.trim().length > 0) {
      const parsed = new Date(body.dueAt);
      if (!isNaN(parsed.getTime())) {
        dueAt = parsed;
      }
    }

    const effort = ["S", "M", "L", "XL"].includes(body.effort) ? body.effort : "M";

    let externalUrl: string | null = null;
    if (typeof body.externalUrl === "string" && body.externalUrl.trim().length > 0) {
      const rawUrl = body.externalUrl.trim();
      if (/^https?:\/\//i.test(rawUrl)) {
        externalUrl = rawUrl.slice(0, 1000);
      }
    }

    const notes = typeof body.notes === "string" && body.notes.trim().length > 0
      ? body.notes.trim().slice(0, 4000)
      : null;

    const id = crypto.randomUUID();
    const now = new Date();

    await db.insert(tasks).values({
      id,
      userId: user.id,
      courseId,
      moodleRef: `custom:${id}`,
      type: "custom",
      title,
      dueAt,
      externalUrl,
      notes,
      effort,
      submitted: false,
      graded: false,
      archivedState: "none",
      pinned: false,
      inProgress: false,
      acceptsLate: false,
      createdAt: now,
      updatedAt: now,
    });

    return NextResponse.json({ success: true, id });
  } catch (err) {
    console.error("Failed to create custom task:", err);
    return NextResponse.json({ error: "Gagal menambahkan tugas." }, { status: 500 });
  }
}
