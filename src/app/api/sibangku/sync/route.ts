import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/ratelimit";
import { syncSibangkuForUser } from "@/lib/sibangku/sync";
import { checkAndSendExamNotifications } from "@/lib/push/notify-tasks";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";
  const rateCheck = await checkRateLimit(`sibangku_sync:${user.id}:${ip}`, 2, 30);
  if (!rateCheck.success) {
    return NextResponse.json(
      { error: "Tunggu sebentar (30 detik) sebelum sync SIBANGKU lagi." },
      { status: 429 }
    );
  }

  const result = await syncSibangkuForUser(user.id);
  if (!result.success) {
    return NextResponse.json(
      { error: result.message, needsReauth: result.needsReauth },
      { status: result.needsReauth ? 401 : 500 }
    );
  }

  checkAndSendExamNotifications(user.id).catch(() => {});

  return NextResponse.json(result);
}
