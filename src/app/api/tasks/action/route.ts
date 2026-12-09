import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { tasks } from "@/lib/db/schema";
import { safeReturnTo } from "@/lib/safe-redirect";
import { eq, and } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const isJson =
    req.headers.get("content-type")?.includes("application/json") ||
    req.headers.get("accept")?.includes("application/json");

  const user = await getCurrentUser();
  if (!user) {
    if (isJson) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  let taskId = "";
  let action = "";
  let returnTo = "/";
  let payload: Record<string, any> = {};

  if (req.headers.get("content-type")?.includes("application/json")) {
    payload = await req.json();
    taskId = String(payload.taskId || "");
    action = String(payload.action || "");
    returnTo = safeReturnTo(payload.returnTo);
  } else {
    const formData = await req.formData();
    taskId = (formData.get("taskId") as string) || "";
    action = (formData.get("action") as string) || "";
    returnTo = safeReturnTo(formData.get("returnTo"));
    payload = {
      days: formData.get("days"),
      hours: formData.get("hours"),
      effort: formData.get("effort"),
      notes: formData.get("notes"),
      subtasks: formData.get("subtasks"),
    };
  }

  if (!taskId || !action) {
    if (isJson) return NextResponse.json({ error: "Missing taskId or action" }, { status: 400 });
    return NextResponse.redirect(new URL(returnTo, req.url), 303);
  }

  const db = await getDb();
  const existing = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)));

  if (existing.length === 0) {
    if (isJson) return NextResponse.json({ error: "Task not found" }, { status: 404 });
    return NextResponse.redirect(new URL(returnTo, req.url), 303);
  }

  const task = existing[0];
  let updatedFields: Record<string, any> = {};

  switch (action) {
    case "pin":
      updatedFields = { pinned: !task.pinned, updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;

    case "in_progress":
      updatedFields = { inProgress: !task.inProgress, updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;

    case "archive":
      updatedFields = { archivedState: "manual", updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;

    case "restore":
      updatedFields = { archivedState: "none", snoozedUntil: null, updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;

    case "snooze": {
      const hoursRaw = payload.hours !== undefined && payload.hours !== null ? Number(payload.hours) : null;
      if (hoursRaw !== null && Number.isFinite(hoursRaw) && hoursRaw >= 1 && hoursRaw <= 24 * 30) {
        const snoozeDate = new Date(Date.now() + hoursRaw * 60 * 60 * 1000);
        updatedFields = { snoozedUntil: snoozeDate, updatedAt: new Date() };
        await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
        break;
      }
      const days = Number.parseInt(String(payload.days || "1"), 10);
      if (!Number.isInteger(days) || days < 1 || days > 30) break;
      const snoozeDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      updatedFields = { snoozedUntil: snoozeDate, updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;
    }

    case "unsnooze":
      updatedFields = { snoozedUntil: null, updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;

    case "effort": {
      const effort = String(payload.effort || "");
      if (["S", "M", "L", "XL"].includes(effort)) {
        updatedFields = { effort, updatedAt: new Date() };
        await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      }
      break;
    }

    case "notes": {
      const notes = typeof payload.notes === "string" ? payload.notes.slice(0, 4000) : "";
      updatedFields = { notes: notes || null, updatedAt: new Date() };
      await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      break;
    }

    case "subtasks": {
      const raw = payload.subtasks;
      if (Array.isArray(raw)) {
        const cleaned = raw
          .slice(0, 30)
          .filter((item) => item && typeof item.text === "string" && item.text.trim().length > 0)
          .map((item) => ({
            id: String(item.id || Math.random().toString(36).slice(2, 10)),
            text: item.text.trim().slice(0, 200),
            done: Boolean(item.done),
          }));
        updatedFields = { subtasks: cleaned, updatedAt: new Date() };
        await db.update(tasks).set(updatedFields).where(eq(tasks.id, taskId));
      }
      break;
    }

    case "delete": {
      // Only allow deleting user-created custom tasks
      if (task.type === "custom") {
        await db.delete(tasks).where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)));
        if (isJson) return NextResponse.json({ success: true, deleted: true });
        return NextResponse.redirect(new URL(returnTo, req.url), 303);
      }
      break;
    }
  }

  if (isJson) {
    return NextResponse.json({ success: true, task: { ...task, ...updatedFields } });
  }
  return NextResponse.redirect(new URL(returnTo, req.url), 303);
}
