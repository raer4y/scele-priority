import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, signSessionToken, logAuditEvent } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/ratelimit";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";
  const userAgent = req.headers.get("user-agent") || "unknown";

  try {
    const formData = await req.formData();
    const username = (formData.get("username") as string)?.trim().toLowerCase();
    const password = formData.get("password") as string;
    const rememberMe = formData.get("rememberMe") === "true";

    if (!username || !password) {
      return NextResponse.redirect(new URL("/login?error=Invalid username or password", req.url), 303);
    }

    // Rate limit: 5 attempts per 15 min per account + IP
    const rateCheck = await checkRateLimit(`login:${username}:${ip}`, 5, 15 * 60);
    if (!rateCheck.success) {
      return NextResponse.redirect(
        new URL("/login?error=Too many failed login attempts. Please wait 15 minutes.", req.url),
        303
      );
    }

    const db = await getDb();
    const userList = await db.select().from(users).where(eq(users.username, username));

    // Generic error to prevent enumeration
    if (userList.length === 0) {
      return NextResponse.redirect(new URL("/login?error=Invalid username or password", req.url), 303);
    }

    const user = userList[0];
    const passwordMatches = await verifyPassword(user.passwordHash, password);
    if (!passwordMatches) {
      return NextResponse.redirect(new URL("/login?error=Invalid username or password", req.url), 303);
    }

    // Create session (rotate session ID on login)
    const { sessionId, expiresAt } = await createSession(user.id, rememberMe, userAgent, ip);
    const token = await signSessionToken(sessionId, expiresAt);

    await logAuditEvent(user.id, "login", `Logged in from ${userAgent.slice(0, 50)}`, ip);

    // Set cookie
    const response = NextResponse.redirect(new URL("/", req.url), 303);
    response.cookies.set("scele_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      expires: expiresAt,
      path: "/",
    });

    return response;
  } catch (err: any) {
    console.error("Login error:", err);
    return NextResponse.redirect(new URL("/login?error=Invalid username or password", req.url), 303);
  }
}
