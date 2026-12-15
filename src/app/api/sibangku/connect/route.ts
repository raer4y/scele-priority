import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";
import { checkRateLimit } from "@/lib/ratelimit";
import { connectAndSyncSibangku } from "@/lib/sibangku/sync";
import { checkAndSendExamNotifications } from "@/lib/push/notify-tasks";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";
  const rateCheck = await checkRateLimit(`sibangku_connect:${user.id}:${ip}`, 10, 300);
  if (!rateCheck.success) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan login SSO. Tunggu beberapa menit lalu coba lagi." },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const rawUsername = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const saveCredentials = body.saveCredentials !== false;

    // Strip UI email domain if user typed full UI email
    const username = rawUsername.replace(/@(?:ui|cs\.ui|office\.ui|alumni\.ui)\.ac\.id$/i, "");

    if (!username || !password) {
      return NextResponse.json(
        { error: "Username dan password SSO UI wajib diisi." },
        { status: 400 }
      );
    }

    const result = await connectAndSyncSibangku(user.id, {
      username,
      password,
      saveCredentials,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.message }, { status: 400 });
    }

    const db = await getDb();
    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      userId: user.id,
      action: "sibangku_connect",
      details: `Connected SIBANGKU for ${username} (saveCredentials=${saveCredentials})`,
      ipAddress: ip,
      createdAt: new Date(),
    });

    checkAndSendExamNotifications(user.id).catch(() => {});

    return NextResponse.json(result);
  } catch (err) {
    console.error("SIBANGKU connect error:", err);
    return NextResponse.json({ error: "Gagal menghubungkan ke SIBANGKU." }, { status: 500 });
  }
}
