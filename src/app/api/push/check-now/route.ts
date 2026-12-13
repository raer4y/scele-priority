import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/ratelimit";
import { checkAndSendTaskNotifications } from "@/lib/push/notify-tasks";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";
  const rateCheck = await checkRateLimit(`push_check_now:${user.id}:${ip}`, 3, 60);
  if (!rateCheck.success) {
    return NextResponse.json(
      { error: "Tunggu sebentar (1 menit) sebelum cek reminder lagi." },
      { status: 429 }
    );
  }

  try {
    const summary = await checkAndSendTaskNotifications(user.id, {}, { ignoreQuietHours: true });
    if (summary.skippedReason === "reminders_disabled") {
      return NextResponse.json({
        success: true,
        sentCount: 0,
        message: "Pengingat harian saat ini dimatikan di Preferensi Notifikasi.",
      });
    }

    return NextResponse.json({
      success: true,
      sentCount: summary.sentCount,
      message:
        summary.sentCount > 0
          ? `Berhasil kirim ${summary.sentCount} reminder tugas/ujian ke perangkat kamu!`
          : "Tidak ada tugas/ujian baru yang perlu diingatkan saat ini (semua sudah diingatkan <18 jam terakhir atau di luar window H-7).",
    });
  } catch (err) {
    console.error("Failed to run manual reminder check:", err);
    return NextResponse.json({ error: "Gagal mengecek reminder saat ini." }, { status: 500 });
  }
}
