import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { and, eq, like } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { sibangkuConnections, exams, auditLog } from "@/lib/db/schema";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const purgeData = body?.purgeData === true;

    const db = await getDb();
    await db.delete(sibangkuConnections).where(eq(sibangkuConnections.userId, user.id));

    if (purgeData) {
      await db
        .delete(exams)
        .where(and(eq(exams.userId, user.id), like(exams.sourceRef, "sibangku:%")));
    }

    const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";
    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      userId: user.id,
      action: "sibangku_disconnect",
      details: `Disconnected SIBANGKU (purgeData=${purgeData})`,
      ipAddress: ip,
      createdAt: new Date(),
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("SIBANGKU disconnect error:", err);
    return NextResponse.json({ error: "Gagal memutuskan koneksi SIBANGKU." }, { status: 500 });
  }
}
