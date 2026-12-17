import { describe, it, expect, beforeAll } from "vitest";
import { encryptToken, decryptToken } from "@/lib/crypto/token";

describe("Token Encryption (AES-256-GCM)", () => {
  beforeAll(() => {
    process.env.TOKEN_ENCRYPTION_KEY = "c4a5b6d7e8f90123456789abcdef0123456789abcdef0123456789abcdef0123";
    process.env.TOKEN_ENCRYPTION_KEY_ID = "v1";
  });

  it("successfully encrypts and decrypts a token for a given user", () => {
    const rawToken = "a1b2c3d4e5f6789012345678abcdef01";
    const userId = "user-uuid-12345";

    const { encryptedToken, nonce, keyId } = encryptToken(rawToken, userId);

    expect(encryptedToken).toBeDefined();
    expect(encryptedToken).not.toEqual(rawToken);
    expect(nonce).toHaveLength(24); // 12 bytes = 24 hex characters
    expect(keyId).toBe("v1");

    const decrypted = decryptToken(encryptedToken, nonce, userId);
    expect(decrypted).toBe(rawToken);
  });

  it("fails decryption if userId (AAD) does not match", () => {
    const rawToken = "a1b2c3d4e5f6789012345678abcdef01";
    const userA = "user-uuid-A";
    const userB = "user-uuid-B";

    const { encryptedToken, nonce } = encryptToken(rawToken, userA);

    // Attempting to decrypt with User B's ID should fail GCM authentication tag verification
    expect(() => {
      decryptToken(encryptedToken, nonce, userB);
    }).toThrow();
  });

  it("generates different nonces for consecutive encryptions of the same token", () => {
    const rawToken = "a1b2c3d4e5f6789012345678abcdef01";
    const userId = "user-uuid-12345";

    const enc1 = encryptToken(rawToken, userId);
    const enc2 = encryptToken(rawToken, userId);

    expect(enc1.nonce).not.toEqual(enc2.nonce);
    expect(enc1.encryptedToken).not.toEqual(enc2.encryptedToken);
  });
});
