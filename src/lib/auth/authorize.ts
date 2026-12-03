import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { sceleConnections, courses, tasks, gradesCache } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";

/**
 * Validates that the requested resource belongs to the currently logged in user.
 * Returns true if allowed, false otherwise.
 */
export async function authorizeUserResource(
  userId: string,
  resourceType: "course" | "task" | "grade" | "connection",
  resourceId: string
): Promise<boolean> {
  const db = await getDb();

  switch (resourceType) {
    case "course": {
      const res = await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, resourceId), eq(courses.userId, userId)));
      return res.length > 0;
    }
    case "task": {
      const res = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.id, resourceId), eq(tasks.userId, userId)));
      return res.length > 0;
    }
    case "grade": {
      const res = await db
        .select({ id: gradesCache.id })
        .from(gradesCache)
        .where(and(eq(gradesCache.id, resourceId), eq(gradesCache.userId, userId)));
      return res.length > 0;
    }
    case "connection": {
      const res = await db
        .select({ id: sceleConnections.id })
        .from(sceleConnections)
        .where(and(eq(sceleConnections.id, resourceId), eq(sceleConnections.userId, userId)));
      return res.length > 0;
    }
    default:
      return false;
  }
}
