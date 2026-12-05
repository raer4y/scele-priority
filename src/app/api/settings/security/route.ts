import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, logAuditEvent } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { users, recoveryCodes, sessions } from "@/lib/db/schema";
import {
  verifyPassword,
  hashPassword,
  isPasswordPwned,
  generateRecoveryCodes,
  hashRecoveryCode,
  NEW_RECOVERY_CODES_COOKIE,
} from "@/lib/auth/password";
import { eq, and, ne } from "drizzle-orm";
import crypto from "crypto";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const formData = await req.formData();
  const action = formData.get("action") as string;
  const db = await getDb();

  const userList = await db.select().from(users).where(eq(users.id, user.id));
  if (userList.length === 0) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }
  const dbUser = userList[0];

  if (action === "change_password") {
    const currentPassword = formData.get("currentPassword") as string;
    const newPassword = formData.get("newPassword") as string;

    const validCurrent = await verifyPassword(dbUser.passwordHash, currentPassword);
    if (!validCurrent) {
      return NextResponse.redirect(new URL("/settings?error=Current password incorrect", req.url), 303);
    }

    if (newPassword.length < 12) {
      return NextResponse.redirect(new URL("/settings?error=New password must be at least 12 characters", req.url), 303);
    }

    const pwned = await isPasswordPwned(newPassword);
    if (pwned) {
      return NextResponse.redirect(new URL("/settings?error=Password exposed in a breach. Choose another.", req.url), 303);
    }

    const newHash = await hashPassword(newPassword);
    await db.update(users).set({ passwordHash: newHash, updatedAt: new Date() }).where(eq(users.id, user.id));

    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));

    await logAuditEvent(user.id, "password_change", "Password changed; other sessions revoked");

    return NextResponse.redirect(new URL("/settings?success=Password updated successfully", req.url), 303);
  } else if (action === "regenerate_codes") {
    const password = formData.get("password") as string;
    const valid = await verifyPassword(dbUser.passwordHash, password);
    if (!valid) {
      return NextResponse.redirect(new URL("/settings?error=Password incorrect", req.url), 303);
    }

    await db.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id));

    const plainCodes = generateRecoveryCodes();
    for (const code of plainCodes) {
      const codeHash = hashRecoveryCode(code);
      await db.insert(recoveryCodes).values({
        id: crypto.randomUUID(),
        userId: user.id,
        codeHash,
        createdAt: new Date(),
      });
    }

    await logAuditEvent(user.id, "recovery_codes_regenerated", "Regenerated 8 single-use recovery codes");

    const response = NextResponse.redirect(
      new URL("/settings?success=New recovery codes generated. Save them now.", req.url),
      303
    );
    response.cookies.set(NEW_RECOVERY_CODES_COOKIE, plainCodes.join(" "), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    return response;
  } else if (action === "dismiss_new_codes") {
    const response = NextResponse.redirect(new URL("/settings", req.url), 303);
    response.cookies.set(NEW_RECOVERY_CODES_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  }

  return NextResponse.redirect(new URL("/settings", req.url), 303);
}
