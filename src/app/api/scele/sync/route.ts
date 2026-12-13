import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { syncUserData } from "@/lib/scele/sync";
import { checkRateLimit } from "@/lib/ratelimit";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";

  const wantsJson = req.headers.get("accept")?.includes("application/json");

  // Rate limit: 1 sync per minute per user/IP
  const rateCheck = await checkRateLimit(`sync:${user.id}:${ip}`, 1, 60);
  if (!rateCheck.success) {
    if (wantsJson) {
      return NextResponse.json({ error: "Please wait 1 minute between syncs" }, { status: 429 });
    }
    return NextResponse.redirect(
      new URL("/?error=Please wait at least 1 minute between syncs.", req.url),
      303
    );
  }

  const result = await syncUserData(user.id, { sendPush: false });
  if (!result.success) {
    if (wantsJson) {
      return NextResponse.json({ error: result.message }, { status: 500 });
    }
    return NextResponse.redirect(
      new URL(`/?error=${encodeURIComponent(result.message)}`, req.url),
      303
    );
  }

  if (wantsJson) {
    return NextResponse.json({ success: true, message: "Sync completed" });
  }

  return NextResponse.redirect(new URL("/", req.url), 303);
}
