import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const formData = await req.formData();
  const password = formData.get("password") as string;

  const db = await getDb();
  const userList = await db.select().from(users).where(eq(users.id, user.id));
  if (userList.length === 0) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const valid = await verifyPassword(userList[0].passwordHash, password);
  if (!valid) {
    return NextResponse.redirect(new URL("/settings?error=Incorrect password. Account deletion aborted.", req.url), 303);
  }

  // Cascading foreign keys will delete sessions, recovery codes, sceleConnections, courses, tasks, grades, audit logs
  await db.delete(users).where(eq(users.id, user.id));

  const response = NextResponse.redirect(new URL("/login?registered=false", req.url), 303);
  response.cookies.delete("scele_session");
  return response;
}
