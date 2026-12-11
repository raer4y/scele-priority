import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { courses, userPreferences } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    if (req.headers.get("accept")?.includes("application/json") || req.headers.get("content-type")?.includes("application/json")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const db = await getDb();
  const contentType = req.headers.get("content-type") || "";

  // 1. JSON Request (API / Client Component auto-save)
  if (contentType.includes("application/json")) {
    const body = await req.json();

    if (typeof body.includeOlderTerms === "boolean") {
      await db
        .insert(userPreferences)
        .values({
          userId: user.id,
          includeOlderTerms: body.includeOlderTerms,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userPreferences.userId],
          set: {
            includeOlderTerms: body.includeOlderTerms,
            updatedAt: new Date(),
          },
        });
    }

    // Update single course
    if (body.courseId) {
      const updateData: Record<string, any> = { updatedAt: new Date() };
      if (typeof body.visible === "boolean") updateData.visible = body.visible;
      if (typeof body.muted === "boolean") updateData.muted = body.muted;
      if (body.priority && ["low", "normal", "high"].includes(body.priority)) {
        updateData.priority = body.priority;
      }
      if (body.nickname !== undefined) {
        const cleanNick = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 32) : "";
        updateData.nickname = cleanNick || null;
      }
      if (typeof body.color === "string" && HEX_COLOR_RE.test(body.color)) {
        updateData.color = body.color;
      }

      await db
        .update(courses)
        .set(updateData)
        .where(and(eq(courses.id, body.courseId), eq(courses.userId, user.id)));
    }

    // Batch courses update
    if (Array.isArray(body.courses)) {
      for (const c of body.courses) {
        if (!c.id) continue;
        const updateData: Record<string, any> = { updatedAt: new Date() };
        if (typeof c.visible === "boolean") updateData.visible = c.visible;
        if (typeof c.muted === "boolean") updateData.muted = c.muted;
        if (c.priority && ["low", "normal", "high"].includes(c.priority)) {
          updateData.priority = c.priority;
        }
        if (c.nickname !== undefined) {
          const cleanNick = typeof c.nickname === "string" ? c.nickname.trim().slice(0, 32) : "";
          updateData.nickname = cleanNick || null;
        }
        if (typeof c.color === "string" && HEX_COLOR_RE.test(c.color)) {
          updateData.color = c.color;
        }

        await db
          .update(courses)
          .set(updateData)
          .where(and(eq(courses.id, c.id), eq(courses.userId, user.id)));
      }
    }

    return NextResponse.json({ success: true });
  }

  // 2. FormData Request (Traditional HTML form submission)
  const formData = await req.formData();
  const formType = formData.get("formType") as string;

  if (formType === "preference") {
    const includeOlderTerms = formData.get("includeOlderTerms") === "true";
    await db
      .insert(userPreferences)
      .values({
        userId: user.id,
        includeOlderTerms,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [userPreferences.userId],
        set: {
          includeOlderTerms,
          updatedAt: new Date(),
        },
      });

    return NextResponse.redirect(new URL("/courses", req.url), 303);
  }

  if (formType === "batch") {
    const includeOlderTerms = formData.get("includeOlderTerms") === "true";
    await db
      .insert(userPreferences)
      .values({
        userId: user.id,
        includeOlderTerms,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [userPreferences.userId],
        set: {
          includeOlderTerms,
          updatedAt: new Date(),
        },
      });

    const courseIds = formData.getAll("courseIds") as string[];
    for (const cid of courseIds) {
      const visible = formData.get(`visible_${cid}`) === "true";
      const priority = (formData.get(`priority_${cid}`) as string) || "normal";

      await db
        .update(courses)
        .set({
          visible,
          priority: ["low", "normal", "high"].includes(priority) ? priority : "normal",
          updatedAt: new Date(),
        })
        .where(and(eq(courses.id, cid), eq(courses.userId, user.id)));
    }

    return NextResponse.redirect(new URL("/courses", req.url), 303);
  }

  const courseId = formData.get("courseId") as string;
  const priority = formData.get("priority") as string;
  const visible = formData.get("visible") === "true";

  if (courseId) {
    await db
      .update(courses)
      .set({
        priority: ["low", "normal", "high"].includes(priority) ? priority : "normal",
        visible,
        updatedAt: new Date(),
      })
      .where(and(eq(courses.id, courseId), eq(courses.userId, user.id)));
  }

  return NextResponse.redirect(new URL("/courses", req.url), 303);
}
