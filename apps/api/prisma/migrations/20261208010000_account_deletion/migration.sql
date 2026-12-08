ALTER TABLE "User" ADD COLUMN "accountDeletedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD CONSTRAINT "user_deleted_account_inactive"
  CHECK ("accountDeletedAt" IS NULL OR (NOT "active" AND "role" = 'USER'));
