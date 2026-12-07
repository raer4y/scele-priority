import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, logAuditEvent } from "@/lib/auth/session";
import { encryptToken } from "@/lib/crypto/token";
import { SceleClient } from "@/lib/scele/client";
import { checkRateLimit } from "@/lib/ratelimit";
import { getDb } from "@/lib/db";
import { sceleConnections } from "@/lib/db/schema";
import { syncUserData } from "@/lib/scele/sync";
import { eq } from "drizzle-orm";
import crypto from "crypto";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const ip = req.headers.get("x-forwarded-for") || "127.0.0.1";

  // Rate limit: 5 key imports per hour per user/IP
  const rateCheck = await checkRateLimit(`key-import:${user.id}:${ip}`, 5, 3600);
  if (!rateCheck.success) {
    return NextResponse.redirect(
      new URL("/settings?error=Too many key import attempts. Please wait an hour.", req.url),
      303
    );
  }

  try {
    const formData = await req.formData();
    const token = (formData.get("token") as string)?.trim();

    // 1. Validate format (32-character hex)
    if (!token || !/^[0-9a-fA-F]{32}$/.test(token)) {
      return NextResponse.redirect(
        new URL("/settings?error=Invalid token format. Must be 32 hexadecimal characters.", req.url),
        303
      );
    }

    // 2. Call core_webservice_get_site_info
    const client = new SceleClient(token);
    const siteInfoRes = await client.getSiteInfo();

    if (!siteInfoRes.success || !siteInfoRes.data) {
      return NextResponse.redirect(
        new URL(
          `/settings?error=${encodeURIComponent(`Could not verify token with SCELE: ${siteInfoRes.error || "Unknown error"}`)}`,
          req.url
        ),
        303
      );
    }

    const siteInfo = siteInfoRes.data;

    // 3. Encrypt and store token
    const { encryptedToken, nonce, keyId } = encryptToken(token, user.id);
    const db = await getDb();

    const existingConn = await db
      .select()
      .from(sceleConnections)
      .where(eq(sceleConnections.userId, user.id));

    if (existingConn.length === 0) {
      await db.insert(sceleConnections).values({
        id: crypto.randomUUID(),
        userId: user.id,
        moodleUserId: siteInfo.userid,
        moodleFullName: siteInfo.fullname,
        moodleSiteName: siteInfo.sitename,
        encryptedToken,
        nonce,
        keyId,
        status: "connected",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await logAuditEvent(user.id, "key_import", "Imported SCELE security key", ip);
    } else {
      await db
        .update(sceleConnections)
        .set({
          moodleUserId: siteInfo.userid,
          moodleFullName: siteInfo.fullname,
          moodleSiteName: siteInfo.sitename,
          encryptedToken,
          nonce,
          keyId,
          status: "connected",
          updatedAt: new Date(),
        })
        .where(eq(sceleConnections.userId, user.id));
      await logAuditEvent(user.id, "key_replace", "Replaced SCELE security key", ip);
    }

    // Run first sync immediately
    await syncUserData(user.id);

    return NextResponse.redirect(new URL("/settings?success=SCELE connected and first sync completed.", req.url), 303);
  } catch (err: any) {
    console.error("Connect SCELE error:", err);
    return NextResponse.redirect(
      new URL("/settings?error=An unexpected error occurred while connecting to SCELE.", req.url),
      303
    );
  }
}
