import { describe, it } from "vitest";
import { getDb } from "@/lib/db";
import { users, recoveryCodes } from "@/lib/db/schema";
import { hashPassword, isPasswordPwned, generateRecoveryCodes, hashRecoveryCode } from "@/lib/auth/password";
import crypto from "crypto";

describe("Test Signup Logic", () => {
  it("runs signup flow", async () => {
    console.log("Checking pwned password...");
    const pwned = await isPasswordPwned("MySuperSecretPassword123!");
    console.log("Pwned result:", pwned);

    console.log("Getting DB...");
    const db = await getDb();
    console.log("DB obtained.");

    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword("MySuperSecretPassword123!");

    console.log("Inserting user...");
    await db.insert(users).values({
      id: userId,
      username: "testuser_" + Date.now(),
      passwordHash,
      timezone: "Asia/Jakarta",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    console.log("User inserted.");

    const codes = generateRecoveryCodes();
    for (const code of codes) {
      const codeHash = hashRecoveryCode(code);
      await db.insert(recoveryCodes).values({
        id: crypto.randomUUID(),
        userId,
        codeHash,
        createdAt: new Date(),
      });
    }
    console.log("Recovery codes inserted successfully.");
  });
});
