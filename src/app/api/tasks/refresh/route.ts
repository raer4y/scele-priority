import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { tasks, sceleConnections } from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/token";
import { SceleClient } from "@/lib/scele/client";
import { eq, and } from "drizzle-orm";

/**
 * Single-task instant submission check (<1s):
 * Queries Moodle only for this specific assignment or quiz and updates its status immediately.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    if (!taskId) {
      return NextResponse.json({ error: "Missing taskId" }, { status: 400 });
    }

    const db = await getDb();
    const [task] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)));

    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    if (task.type === "custom" || (!task.moodleRef.startsWith("assign:") && !task.moodleRef.startsWith("quiz:"))) {
      return NextResponse.json({ success: true, submitted: task.submitted, checked: false });
    }

    const [conn] = await db
      .select()
      .from(sceleConnections)
      .where(eq(sceleConnections.userId, user.id));

    if (!conn || conn.status !== "connected") {
      return NextResponse.json({ error: "SCELE not connected" }, { status: 400 });
    }

    const token = decryptToken(conn.encryptedToken, conn.nonce, user.id);
    const client = new SceleClient(token);

    let isSubmitted = task.submitted;
    let isGraded = task.graded;

    if (task.moodleRef.startsWith("assign:")) {
      const assignId = parseInt(task.moodleRef.slice("assign:".length), 10);
      if (!isNaN(assignId)) {
        const res = await client.getSubmissionStatus(assignId);
        if (res.success && res.data) {
          const lastAttempt = res.data.lastattempt;
          isSubmitted =
            lastAttempt?.submission?.status === "submitted" ||
            lastAttempt?.teamsubmission?.status === "submitted";
          isGraded = lastAttempt?.gradingstatus === "graded";
        }
      }
    } else if (task.moodleRef.startsWith("quiz:")) {
      const quizId = parseInt(task.moodleRef.slice("quiz:".length), 10);
      if (!isNaN(quizId)) {
        const res = await client.getQuizUserAttempts(quizId, conn.moodleUserId);
        if (res.success && res.data) {
          isSubmitted = res.data.attempts.some((a) => a.state === "finished");
        }
      }
    }

    const newArchivedState =
      isSubmitted || isGraded
        ? "auto"
        : task.archivedState === "manual"
        ? "manual"
        : "none";

    await db
      .update(tasks)
      .set({
        submitted: isSubmitted,
        graded: isGraded,
        archivedState: newArchivedState,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, task.id));

    return NextResponse.json({
      success: true,
      checked: true,
      submitted: isSubmitted,
      graded: isGraded,
      archivedState: newArchivedState,
    });
  } catch (err) {
    console.error("Single task refresh failed:", err);
    return NextResponse.json({ error: "Gagal cek status dari SCELE." }, { status: 500 });
  }
}
