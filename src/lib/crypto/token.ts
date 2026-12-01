import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96 bits nonce

function getMasterKey(): Buffer {
  const hexKey = process.env.TOKEN_ENCRYPTION_KEY;
  if (!hexKey) {
    throw new Error("TOKEN_ENCRYPTION_KEY is not defined in environment variables");
  }
  const buf = Buffer.from(hexKey, "hex");
  if (buf.length !== 32) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must be exactly 32 bytes (64 hex characters), got ${buf.length} bytes`);
  }
  return buf;
}

export function getKeyId(): string {
  return process.env.TOKEN_ENCRYPTION_KEY_ID || "v1";
}

/**
 * Encrypts a plaintext token using AES-256-GCM.
 * A unique 96-bit nonce is generated per encryption.
 * The userId is passed as Additional Authenticated Data (AAD) to bind ciphertext to user.
 */
export function encryptToken(plaintext: string, userId: string): { encryptedToken: string; nonce: string; keyId: string } {
  const masterKey = getMasterKey();
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, masterKey, iv);
  cipher.setAAD(Buffer.from(userId, "utf-8"));

  let encrypted = cipher.update(plaintext, "utf-8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag();
  // Store ciphertext + authTag together (tag is 16 bytes = 32 hex chars)
  const combined = encrypted + authTag.toString("hex");

  return {
    encryptedToken: combined,
    nonce: iv.toString("hex"),
    keyId: getKeyId(),
  };
}

/**
 * Decrypts ciphertext using AES-256-GCM.
 * Plaintext should be kept in memory only for the duration of the call.
 */
export function decryptToken(encryptedToken: string, nonceHex: string, userId: string): string {
  const masterKey = getMasterKey();
  const iv = Buffer.from(nonceHex, "hex");

  // Auth tag is the last 32 hex chars (16 bytes)
  if (encryptedToken.length < 32) {
    throw new Error("Invalid ciphertext format");
  }
  const tagHex = encryptedToken.slice(-32);
  const dataHex = encryptedToken.slice(0, -32);

  const authTag = Buffer.from(tagHex, "hex");
  const decipher = crypto.createDecipheriv(ALGORITHM, masterKey, iv);
  decipher.setAAD(Buffer.from(userId, "utf-8"));
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(dataHex, "hex", "utf-8");
  decrypted += decipher.final("utf-8");

  return decrypted;
}
