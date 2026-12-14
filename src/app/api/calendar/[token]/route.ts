import { NextRequest, NextResponse } from "next/server";
import { buildCalendar } from "@/lib/calendar/ics";
import { findFeedUserId, loadFeedRows, toFeedEvents, loadExamFeedEvents } from "@/lib/calendar/feed";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const userId = await findFeedUserId(token);
  if (!userId) {
    return new NextResponse("Not found", { status: 404 });
  }

  const modeParam = req.nextUrl.searchParams.get("mode");
  const scopeParam = req.nextUrl.searchParams.get("scope");
  const isExamsOnly = scopeParam === "exams";
  const isExact = isExamsOnly ? modeParam !== "allday" : modeParam === "exact";

  const examEvents = await loadExamFeedEvents(userId, true);
  const events = isExamsOnly
    ? examEvents
    : [...toFeedEvents(await loadFeedRows(userId), true), ...examEvents];

  const calendarName = isExamsOnly ? "Jadwal Ujian SIBANGKU" : "SCELE Deadlines";
  const fileName = isExamsOnly ? "jadwal-ujian-sibangku.ics" : "scele-deadlines.ics";

  const ics = buildCalendar(events, new Date(), calendarName, {
    mode: isExact ? "exact" : "allday",
  });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${fileName}"`,
      "X-Robots-Tag": "noindex",
    },
  });
}
