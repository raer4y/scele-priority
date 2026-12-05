import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { isSupportedTimezone } from "@/lib/timezones";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url), 303);
  }

  const formData = await req.formData();
  const timezone = formData.get("timezone");
  if (typeof timezone !== "string" || !isSupportedTimezone(timezone)) {
    return NextResponse.redirect(new URL("/settings?error=Unsupported time zone", req.url), 303);
  }

  const db = await getDb();
  await db
    .update(users)
    .set({ timezone, updatedAt: new Date() })
    .where(eq(users.id, user.id));

  return NextResponse.redirect(new URL("/settings?success=Time zone updated", req.url), 303);
}
