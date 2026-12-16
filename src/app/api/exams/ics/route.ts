import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { buildCalendar } from "@/lib/calendar/ics";
import { loadExamFeedEvents } from "@/lib/calendar/feed";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const examEvents = await loadExamFeedEvents(user.id, true);
  const ics = buildCalendar(examEvents, new Date(), "Jadwal Ujian SIBANGKU", {
    mode: "exact",
  });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="jadwal-ujian-sibangku.ics"',
    },
  });
}
