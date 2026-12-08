import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export function createJsonCipher(secret) {
  const key = createHash("sha256").update(secret).digest();
  return {
    encrypt(value) {
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, iv);
      const bytes = Buffer.concat([
        cipher.update(JSON.stringify(value), "utf8"),
        cipher.final(),
      ]);
      return [iv, cipher.getAuthTag(), bytes]
        .map((v) => v.toString("base64url"))
        .join(".");
    },
    decrypt(payload) {
      const [iv, tag, bytes] = payload
        .split(".")
        .map((v) => Buffer.from(v, "base64url"));
      const cipher = createDecipheriv("aes-256-gcm", key, iv);
      cipher.setAuthTag(tag);
      return JSON.parse(
        Buffer.concat([cipher.update(bytes), cipher.final()]).toString("utf8"),
      );
    },
  };
}
