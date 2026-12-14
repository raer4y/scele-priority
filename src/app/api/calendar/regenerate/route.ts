import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, logAuditEvent } from "@/lib/auth/session";
import { saveFeed } from "@/lib/calendar/feed";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  await saveFeed(user.id);
  await logAuditEvent(user.id, "calendar_feed_regenerate");

  const message = encodeURIComponent(
    "Calendar link created or replaced. Any older calendar link has stopped working.",
  );
  const referer = req.headers.get("referer");
  let returnPath = "/";
  if (referer) {
    try {
      const url = new URL(referer);
      returnPath = url.pathname;
    } catch {}
  }
  return NextResponse.redirect(new URL(`${returnPath}?success=${message}`, req.url), 303);
}
