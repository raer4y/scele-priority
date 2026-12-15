import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { sibangkuConnections, exams } from "@/lib/db/schema";
import { encryptToken, decryptToken } from "@/lib/crypto/token";
import { loginSibangkuViaSso, fetchSibangkuSchedule } from "./client";
import type { ParsedSibangkuPage } from "./parser";

export interface SibangkuSyncResult {
  success: boolean;
  message: string;
  examCount?: number;
  studentName?: string | null;
  studentNpm?: string | null;
  needsReauth?: boolean;
}

function sessionAad(userId: string) {
  return `${userId}:sibangku-session`;
}

function passwordAad(userId: string) {
  return `${userId}:sibangku-password`;
}

async function persistParsedSchedule(userId: string, page: ParsedSibangkuPage) {
  const db = await getDb();
  const now = new Date();

  const existingRows = await db.select().from(exams).where(eq(exams.userId, userId));
  const existingMap = new Map<string, typeof existingRows[0]>();
  for (const row of existingRows) {
    existingMap.set(row.sourceRef, row);
  }

  const incomingRefs = new Set<string>();

  for (const item of page.exams) {
    incomingRefs.add(item.sourceRef);
    const prev = existingMap.get(item.sourceRef);

    if (!prev) {
      await db.insert(exams).values({
        id: crypto.randomUUID(),
        userId,
        sourceRef: item.sourceRef,
        courseName: item.courseName,
        examType: item.examType,
        dateLabel: item.dateLabel,
        timeLabel: item.timeLabel,
        startAt: item.startAt,
        endAt: item.endAt,
        room: item.room,
        building: item.building,
        seat: item.seat,
        seatMapUrl: item.seatMapUrl,
        notifiedH7: false,
        notifiedH3: false,
        notifiedH1: false,
        notifiedSoon: false,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      await db
        .update(exams)
        .set({
          courseName: item.courseName,
          examType: item.examType,
          dateLabel: item.dateLabel,
          timeLabel: item.timeLabel,
          startAt: item.startAt,
          endAt: item.endAt,
          room: item.room,
          building: item.building,
          seat: item.seat,
          seatMapUrl: item.seatMapUrl,
          updatedAt: now,
        })
        .where(eq(exams.id, prev.id));
    }
  }

  // Remove stale sibangku:* rows if the live table returned exams and dropped old ones
  if (page.exams.length > 0 || page.emptyNotice) {
    for (const prev of existingRows) {
      if (prev.sourceRef.startsWith("sibangku:") && !incomingRefs.has(prev.sourceRef)) {
        await db.delete(exams).where(and(eq(exams.id, prev.id), eq(exams.userId, userId)));
      }
    }
  }
}

export async function connectAndSyncSibangku(
  userId: string,
  input: { username: string; password: string; saveCredentials: boolean }
): Promise<SibangkuSyncResult> {
  const cleanUsername = input.username.trim();
  const auth = await loginSibangkuViaSso(cleanUsername, input.password);
  if (!auth.success || !auth.sessionCookieHeader) {
    return {
      success: false,
      message: auth.error || "Login SSO UI gagal.",
    };
  }

  const sessEnc = encryptToken(auth.sessionCookieHeader, sessionAad(userId));
  const passEnc = input.saveCredentials
    ? encryptToken(input.password, passwordAad(userId))
    : null;

  const scheduleRes = await fetchSibangkuSchedule(auth.sessionCookieHeader);
  const db = await getDb();
  const now = new Date();

  const page = scheduleRes.page;
  if (scheduleRes.success && page) {
    await persistParsedSchedule(userId, page);
  }

  const status = scheduleRes.success ? "connected" : "error";
  const lastSyncResult = scheduleRes.success
    ? page?.exams.length
      ? `Berhasil sync ${page.exams.length} jadwal ujian`
      : page?.emptyNotice || "Terhubung (belum ada jadwal ujian dirilis)"
    : scheduleRes.error || "Gagal mengambil jadwal";

  await db
    .insert(sibangkuConnections)
    .values({
      id: crypto.randomUUID(),
      userId,
      ssoUsername: cleanUsername,
      studentName: page?.studentName || null,
      studentNpm: page?.studentNpm || null,
      encryptedSession: sessEnc.encryptedToken,
      sessionNonce: sessEnc.nonce,
      encryptedPassword: passEnc?.encryptedToken || null,
      passwordNonce: passEnc?.nonce || null,
      keyId: sessEnc.keyId,
      status,
      lastSyncedAt: now,
      lastSyncResult,
      diagnostics: page ? { headers: page.detectedHeaders, count: page.exams.length } : null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [sibangkuConnections.userId],
      set: {
        ssoUsername: cleanUsername,
        studentName: page?.studentName || null,
        studentNpm: page?.studentNpm || null,
        encryptedSession: sessEnc.encryptedToken,
        sessionNonce: sessEnc.nonce,
        encryptedPassword: passEnc?.encryptedToken || null,
        passwordNonce: passEnc?.nonce || null,
        keyId: sessEnc.keyId,
        status,
        lastSyncedAt: now,
        lastSyncResult,
        diagnostics: page ? { headers: page.detectedHeaders, count: page.exams.length } : null,
        updatedAt: now,
      },
    });

  if (!scheduleRes.success) {
    return {
      success: false,
      message: scheduleRes.error || "Login SSO berhasil, tapi gagal mengambil halaman /jadwal/ SIBANGKU.",
    };
  }

  return {
    success: true,
    message: lastSyncResult,
    examCount: page?.exams.length || 0,
    studentName: page?.studentName || null,
    studentNpm: page?.studentNpm || null,
  };
}

export async function syncSibangkuForUser(userId: string): Promise<SibangkuSyncResult> {
  const db = await getDb();
  const [conn] = await db
    .select()
    .from(sibangkuConnections)
    .where(eq(sibangkuConnections.userId, userId));

  if (!conn) {
    return { success: false, message: "SIBANGKU belum terhubung." };
  }

  let sessionCookie = "";
  if (conn.encryptedSession && conn.sessionNonce) {
    try {
      sessionCookie = decryptToken(conn.encryptedSession, conn.sessionNonce, sessionAad(userId));
    } catch {
      sessionCookie = "";
    }
  }

  let fetchRes = sessionCookie
    ? await fetchSibangkuSchedule(sessionCookie)
    : { success: false, needsReauth: true, error: "Sesi belum tersedia." };

  // Transparent auto re-login using encrypted SSO credentials if session expired
  if (!fetchRes.success && fetchRes.needsReauth && conn.encryptedPassword && conn.passwordNonce) {
    try {
      const savedPass = decryptToken(conn.encryptedPassword, conn.passwordNonce, passwordAad(userId));
      const reauth = await loginSibangkuViaSso(conn.ssoUsername, savedPass);
      if (reauth.success && reauth.sessionCookieHeader) {
        const sessEnc = encryptToken(reauth.sessionCookieHeader, sessionAad(userId));
        await db
          .update(sibangkuConnections)
          .set({
            encryptedSession: sessEnc.encryptedToken,
            sessionNonce: sessEnc.nonce,
            keyId: sessEnc.keyId,
            status: "connected",
            updatedAt: new Date(),
          })
          .where(eq(sibangkuConnections.userId, userId));
        fetchRes = await fetchSibangkuSchedule(reauth.sessionCookieHeader);
      } else {
        await db
          .update(sibangkuConnections)
          .set({
            status: "needs_reauth",
            lastSyncResult: reauth.error || "Login SSO gagal saat auto-sync",
            updatedAt: new Date(),
          })
          .where(eq(sibangkuConnections.userId, userId));
        return {
          success: false,
          needsReauth: true,
          message: reauth.error || "Kredensial SSO UI gagal saat auto-refresh. Silakan login ulang.",
        };
      }
    } catch {
      return {
        success: false,
        needsReauth: true,
        message: "Gagal mendekripsi kredensial SSO. Silakan login ulang.",
      };
    }
  }

  if (!fetchRes.success || !fetchRes.page) {
    const newStatus = fetchRes.needsReauth ? "needs_reauth" : "error";
    await db
      .update(sibangkuConnections)
      .set({
        status: newStatus,
        lastSyncResult: fetchRes.error || "Gagal sync SIBANGKU",
        updatedAt: new Date(),
      })
      .where(eq(sibangkuConnections.userId, userId));

    return {
      success: false,
      needsReauth: fetchRes.needsReauth,
      message: fetchRes.error || "Gagal sync SIBANGKU.",
    };
  }

  await persistParsedSchedule(userId, fetchRes.page);
  const now = new Date();
  const count = fetchRes.page.exams.length;
  const lastSyncResult =
    count > 0
      ? `Berhasil sync ${count} jadwal ujian`
      : fetchRes.page.emptyNotice || "Terhubung (belum ada jadwal ujian dirilis)";

  await db
    .update(sibangkuConnections)
    .set({
      status: "connected",
      studentName: fetchRes.page.studentName || conn.studentName,
      studentNpm: fetchRes.page.studentNpm || conn.studentNpm,
      lastSyncedAt: now,
      lastSyncResult,
      diagnostics: { headers: fetchRes.page.detectedHeaders, count },
      updatedAt: now,
    })
    .where(eq(sibangkuConnections.userId, userId));

  return {
    success: true,
    message: lastSyncResult,
    examCount: count,
    studentName: fetchRes.page.studentName || conn.studentName,
    studentNpm: fetchRes.page.studentNpm || conn.studentNpm,
  };
}
