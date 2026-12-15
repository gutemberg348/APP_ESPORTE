ALTER TYPE "TicketPaymentMethod" ADD VALUE 'PAGBANK';

CREATE TABLE "PagBankAccount" (
    "id" UUID NOT NULL,
    "tenantSlug" VARCHAR(60) NOT NULL,
    "environment" VARCHAR(20) NOT NULL,
    "sellerId" TEXT,
    "method" VARCHAR(16) NOT NULL,
    "credentialsEncrypted" TEXT NOT NULL,
    "refreshAt" TIMESTAMP(3),
    "refreshLeaseUntil" TIMESTAMP(3),
    "refreshLeaseToken" UUID,
    CONSTRAINT "PagBankAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PagBankSetting" (
    "tenantSlug" VARCHAR(60) NOT NULL,
    "environment" VARCHAR(20) NOT NULL,
    "clientId" TEXT,
    "applicationEncrypted" TEXT,
    "activeAccountId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "PagBankSetting_pkey" PRIMARY KEY ("tenantSlug", "environment"),
    CONSTRAINT "PagBankSetting_activeAccountId_fkey" FOREIGN KEY ("activeAccountId") REFERENCES "PagBankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PagBankAuthorization" (
    "stateHash" TEXT NOT NULL,
    "tenantSlug" VARCHAR(60) NOT NULL,
    "environment" VARCHAR(20) NOT NULL,
    "actorId" UUID NOT NULL,
    "settingsVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PagBankAuthorization_pkey" PRIMARY KEY ("stateHash")
);

ALTER TABLE "GatewayIntent" ADD COLUMN "pagBankAccountId" UUID,
    ADD COLUMN "providerResourceId" TEXT,
    ADD CONSTRAINT "GatewayIntent_pagBankAccountId_fkey" FOREIGN KEY ("pagBankAccountId") REFERENCES "PagBankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GatewayIntent" DROP CONSTRAINT "GatewayIntent_provider_valid",
    ADD CONSTRAINT "GatewayIntent_provider_valid" CHECK ("provider" IN ('asaas', 'sicredi', 'pagbank')),
    ADD CONSTRAINT "GatewayIntent_pagbank_reference_valid" CHECK (
        ("provider" <> 'pagbank' AND "pagBankAccountId" IS NULL) OR
        ("provider" = 'pagbank' AND "pagBankAccountId" IS NOT NULL AND "chargeId" IS NULL AND
         "providerReference" IS NOT NULL AND "providerReference" ~ '^PGB[0-9a-f]{32}$')
    );

ALTER TABLE "GatewayWebhook" DROP CONSTRAINT "GatewayWebhook_provider_valid",
    ADD CONSTRAINT "GatewayWebhook_provider_valid" CHECK ("provider" IN ('asaas', 'sicredi', 'pagbank'));

CREATE INDEX "PagBankAccount_tenantSlug_environment_sellerId_idx" ON "PagBankAccount"("tenantSlug", "environment", "sellerId");
CREATE UNIQUE INDEX "PagBankSetting_activeAccountId_key" ON "PagBankSetting"("activeAccountId");
CREATE INDEX "PagBankAuthorization_expiresAt_idx" ON "PagBankAuthorization"("expiresAt");
CREATE UNIQUE INDEX "GatewayIntent_provider_environment_providerResourceId_key" ON "GatewayIntent"("provider", "environment", "providerResourceId");
