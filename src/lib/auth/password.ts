import { hash, verify } from "@node-rs/argon2";
import crypto from "crypto";

// Argon2id options
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  outputLen: 32,
  parallelism: 1,
};

export const NEW_RECOVERY_CODES_COOKIE = "scele_new_recovery_codes";

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hashVal: string, password: string): Promise<boolean> {
  try {
    return await verify(hashVal, password);
  } catch {
    return false;
  }
}

/**
 * Checks HIBP k-anonymity API for breached passwords.
 * Fails safely (returns false if HIBP network request times out or fails).
 */
export async function isPasswordPwned(password: string): Promise<boolean> {
  try {
    const sha1 = crypto.createHash("sha1").update(password).digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000); // 2s max

    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true" },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) return false;
    const body = await res.text();
    const lines = body.split("\n");
    for (const line of lines) {
      const [hashSuffix] = line.split(":");
      if (hashSuffix && hashSuffix.trim() === suffix) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Generates 8 single-use recovery codes with 64 bits of entropy each (formatted as XXXX-XXXX-XXXX-XXXX)
 */
export function generateRecoveryCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < 8; i++) {
    const raw = crypto.randomBytes(8).toString("hex").toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12)}`);
  }
  return codes;
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-F0-9]/g, "");
  return crypto.createHash("sha256").update(normalized).digest("hex");
}
