ALTER TABLE "SocialIdentity" ADD COLUMN "appleRefreshTokenEncrypted" TEXT;
ALTER TABLE "SocialAuthAttempt" ADD COLUMN "appleRefreshTokenEncrypted" TEXT;

CREATE TABLE "AppleTokenRevocation" (
  "id" UUID NOT NULL PRIMARY KEY,
  "payload" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AppleTokenRevocation_nextAttemptAt_idx" ON "AppleTokenRevocation" ("nextAttemptAt");
