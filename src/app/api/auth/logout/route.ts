import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, revokeSession, logAuditEvent } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (user) {
      await revokeSession(user.sessionId);
      await logAuditEvent(user.id, "logout", "User logged out");
    }

    const response = NextResponse.redirect(new URL("/login", req.url), 303);
    response.cookies.delete("scele_session");
    return response;
  } catch {
    const response = NextResponse.redirect(new URL("/login", req.url), 303);
    response.cookies.delete("scele_session");
    return response;
  }
}
