import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { exams } from "@/lib/db/schema";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = await getDb();
    const rows = await db.select().from(exams).where(eq(exams.userId, user.id));
    const formatted = rows
      .map((ex: any) => ({
        id: ex.id,
        sourceRef: ex.sourceRef,
        courseName: ex.courseName,
        examType: ex.examType,
        dateLabel: ex.dateLabel ?? null,
        timeLabel: ex.timeLabel ?? null,
        startAt: ex.startAt ? new Date(ex.startAt).toISOString() : null,
        endAt: ex.endAt ? new Date(ex.endAt).toISOString() : null,
        room: ex.room ?? null,
        building: ex.building ?? null,
        seat: ex.seat ?? null,
        seatMapUrl: ex.seatMapUrl ?? null,
        notes: ex.notes ?? null,
      }))
      .sort((a: { startAt: string | null; courseName: string }, b: { startAt: string | null; courseName: string }) => {
        const da = a.startAt ? new Date(a.startAt).getTime() : 9999999999999;
        const dbTime = b.startAt ? new Date(b.startAt).getTime() : 9999999999999;
        if (da !== dbTime) return da - dbTime;
        return a.courseName.localeCompare(b.courseName);
      });

    return NextResponse.json({ exams: formatted });
  } catch (err) {
    console.error("Failed to fetch exams:", err);
    return NextResponse.json({ error: "Gagal memuat daftar ujian." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const courseName = typeof body.courseName === "string" ? body.courseName.trim() : "";
    if (!courseName || courseName.length > 160) {
      return NextResponse.json({ error: "Nama mata kuliah wajib diisi." }, { status: 400 });
    }

    const examType = typeof body.examType === "string" && body.examType.trim()
      ? body.examType.trim().slice(0, 24)
      : "Ujian";

    let startAt: Date | null = null;
    if (typeof body.startAt === "string" && body.startAt.trim()) {
      const d = new Date(body.startAt);
      if (!isNaN(d.getTime())) startAt = d;
    }

    let endAt: Date | null = null;
    if (typeof body.endAt === "string" && body.endAt.trim()) {
      const d = new Date(body.endAt);
      if (!isNaN(d.getTime())) endAt = d;
    } else if (startAt) {
      endAt = new Date(startAt.getTime() + 2 * 60 * 60 * 1000);
    }

    const room = typeof body.room === "string" && body.room.trim() ? body.room.trim().slice(0, 40) : null;
    const building = typeof body.building === "string" && body.building.trim() ? body.building.trim().slice(0, 60) : null;
    const seat = typeof body.seat === "string" && body.seat.trim() ? body.seat.trim().slice(0, 32) : null;
    const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 1000) : null;
    const seatMapUrl = room
      ? `https://ujian.cs.ui.ac.id/ruangan/ruang/${encodeURIComponent(room)}/`
      : null;

    const id = crypto.randomUUID();
    const now = new Date();

    const db = await getDb();
    await db.insert(exams).values({
      id,
      userId: user.id,
      sourceRef: `manual:${id}`,
      courseName,
      examType,
      startAt,
      endAt,
      room,
      building,
      seat,
      seatMapUrl,
      notes,
      createdAt: now,
      updatedAt: now,
    });

    return NextResponse.json({ success: true, id });
  } catch (err) {
    console.error("Failed to create exam:", err);
    return NextResponse.json({ error: "Gagal menyimpan jadwal ujian." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Missing exam id" }, { status: 400 });
    }

    const db = await getDb();
    await db.delete(exams).where(and(eq(exams.id, id), eq(exams.userId, user.id)));

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Gagal menghapus jadwal ujian." }, { status: 500 });
  }
}
