ALTER TABLE "FinancialSettings" ADD COLUMN "channelRules" JSONB;
ALTER TABLE "ingresso_v1_pedidos" ADD COLUMN "financialPolicy" JSONB;
ALTER TABLE "TicketFinancial"
  ALTER COLUMN "paymentId" DROP NOT NULL,
  ADD COLUMN "heldByClub" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "counterOrderId" UUID UNIQUE REFERENCES "ingresso_v1_pedidos"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "TicketFinancial_one_sale" CHECK (num_nonnulls("paymentId", "counterOrderId") = 1);
