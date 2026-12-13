import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { sendPushToUser } from "@/lib/push/webpush";

export async function POST(_req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sendPushToUser(user.id, {
      title: "Notif udah jalan nih!",
      body: "Aman, notif dari SCELE Priority udah nyambung ke device ini.",
      url: "/",
      tag: "test-notification-" + Date.now(),
    });

    if (result.sent === 0) {
      return NextResponse.json(
        {
          error:
            result.failed > 0
              ? `Gagal kirim ke perangkat (${result.lastError || "endpoint expired"}). Coba matikan lalu nyalakan ulang tombol Push Notifications di device ini.`
              : "Belum ada perangkat yang terdaftar. Klik tombol Enable Push Notifications dulu ya.",
          failed: result.failed,
          expiredRemoved: result.expiredRemoved,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      sent: result.sent,
      failed: result.failed,
      expiredRemoved: result.expiredRemoved,
    });
  } catch (err: any) {
    console.error("Failed to send test push:", err);
    return NextResponse.json({ error: "Gagal mengirim test notification" }, { status: 500 });
  }
}
