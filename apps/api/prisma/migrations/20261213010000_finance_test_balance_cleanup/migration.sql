ALTER TABLE "TicketFinancial" ADD COLUMN "balanceExclusionId" UUID;
ALTER TABLE "TicketFinancial"
  ADD CONSTRAINT "TicketFinancial_balanceExclusionId_fkey"
  FOREIGN KEY ("balanceExclusionId") REFERENCES "AuditLog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
