import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { users, recoveryCodes } from "@/lib/db/schema";
import { hashPassword, hashRecoveryCode, isPasswordPwned } from "@/lib/auth/password";
import { revokeAllSessionsForUser, logAuditEvent } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/ratelimit";
import { eq, and, isNull } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";

  try {
    const formData = await req.formData();
    const username = (formData.get("username") as string)?.trim().toLowerCase();
    const recoveryCode = (formData.get("recoveryCode") as string)?.trim();
    const newPassword = formData.get("newPassword") as string;

    if (!username || !recoveryCode || !newPassword) {
      return NextResponse.redirect(new URL("/recover?error=All fields are required", req.url), 303);
    }

    if (newPassword.length < 12) {
      return NextResponse.redirect(new URL("/recover?error=Password must be at least 12 characters", req.url), 303);
    }

    // Rate limit: 5 recovery attempts per hour
    const rateCheck = await checkRateLimit(`recover:${ip}`, 5, 3600);
    if (!rateCheck.success) {
      return NextResponse.redirect(new URL("/recover?error=Too many attempts. Please try again later.", req.url), 303);
    }

    const pwned = await isPasswordPwned(newPassword);
    if (pwned) {
      return NextResponse.redirect(new URL("/recover?error=This password has been exposed in a data breach.", req.url), 303);
    }

    const db = await getDb();
    const userList = await db.select().from(users).where(eq(users.username, username));
    if (userList.length === 0) {
      return NextResponse.redirect(new URL("/recover?error=Invalid username or recovery code", req.url), 303);
    }

    const user = userList[0];
    const hashedGivenCode = hashRecoveryCode(recoveryCode);

    // Find matching unused recovery code
    const validCodes = await db
      .select()
      .from(recoveryCodes)
      .where(and(eq(recoveryCodes.userId, user.id), eq(recoveryCodes.codeHash, hashedGivenCode), isNull(recoveryCodes.usedAt)));

    if (validCodes.length === 0) {
      return NextResponse.redirect(new URL("/recover?error=Invalid or already used recovery code", req.url), 303);
    }

    // Mark code as used
    await db
      .update(recoveryCodes)
      .set({ usedAt: new Date() })
      .where(eq(recoveryCodes.id, validCodes[0].id));

    // Update password
    const newPasswordHash = await hashPassword(newPassword);
    await db
      .update(users)
      .set({ passwordHash: newPasswordHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    // Revoke all sessions across devices
    await revokeAllSessionsForUser(user.id);
    await logAuditEvent(user.id, "password_reset", "Password reset using recovery code", ip);

    return NextResponse.redirect(new URL("/recover?success=true", req.url), 303);
  } catch (err) {
    console.error("Recovery error:", err);
    return NextResponse.redirect(new URL("/recover?error=An unexpected error occurred", req.url), 303);
  }
}
