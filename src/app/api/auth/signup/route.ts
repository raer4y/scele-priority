import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { users, recoveryCodes } from "@/lib/db/schema";
import { hashPassword, isPasswordPwned, generateRecoveryCodes, hashRecoveryCode } from "@/lib/auth/password";
import { checkRateLimit } from "@/lib/ratelimit";
import { z } from "zod";
import { eq } from "drizzle-orm";
import crypto from "crypto";

const SignupSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(32, "Username must be at most 32 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain alphanumeric characters, underscores, and dashes"),
  password: z.string().min(12, "Password must be at least 12 characters"),
  confirmPassword: z.string(),
});

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";

    // Rate limit: 5 signups per hour per IP
    const rateCheck = await checkRateLimit(`signup:${ip}`, 5, 3600);
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many signups. Please try again later." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = SignupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const { username, password, confirmPassword } = parsed.data;

    if (password !== confirmPassword) {
      return NextResponse.json({ error: "Passwords do not match" }, { status: 400 });
    }

    // Check breached password
    const pwned = await isPasswordPwned(password);
    if (pwned) {
      return NextResponse.json(
        { error: "This password has been exposed in a known data breach. Please choose a different password." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const normalizedUsername = username.toLowerCase();

    // Check if username is taken
    const existing = await db.select().from(users).where(eq(users.username, normalizedUsername));
    if (existing.length > 0) {
      return NextResponse.json(
        { error: "Username is already taken" },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(password);
    const userId = crypto.randomUUID();

    await db.insert(users).values({
      id: userId,
      username: normalizedUsername,
      passwordHash,
      timezone: "Asia/Jakarta",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Generate 8 recovery codes
    const plainCodes = generateRecoveryCodes();
    for (const code of plainCodes) {
      const codeHash = hashRecoveryCode(code);
      await db.insert(recoveryCodes).values({
        id: crypto.randomUUID(),
        userId,
        codeHash,
        createdAt: new Date(),
      });
    }

    return NextResponse.json({
      success: true,
      recoveryCodes: plainCodes,
    });
  } catch (err) {
    console.error("Signup error details:", err);
    return NextResponse.json({ error: "Failed to create account" }, { status: 500 });
  }
}
