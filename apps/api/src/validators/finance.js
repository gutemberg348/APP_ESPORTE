import { z } from "zod";
const money = z.number().int().min(0).max(100000000);
export const confirmFeeSchema = z.object({ id: z.uuid(), version: z.number().int().nonnegative(), feeCents: money }).strict();
export const cleanupTestBalanceSchema = z.object({
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  reason: z.string().trim().min(10).max(500),
  confirmed: z.literal(true),
}).strict();
export const saleChannel = z.enum(["ONLINE", "COUNTER_CASH", "COUNTER_CARD", "COUNTER_PIX", "TERMINAL_CARD", "TERMINAL_PIX"]);
export const adoptCounterSchema = z.object({ id: z.uuid(), channel: saleChannel.exclude(["ONLINE"]), reason: z.string().trim().min(10).max(500) }).strict();
export const adoptManualSchema = adoptCounterSchema.extend({ channel: saleChannel, feeCents: money });
const rule = z.object({
  mode: z.enum(["PERCENT", "FIXED", "PER_TICKET"]),
  value: money,
  recipient: z.enum(["COMPANY", "CLUB"]),
}).strict().refine(r => r.mode !== "PERCENT" || r.value <= 10000, "A comissão não pode ultrapassar 100%.");
export const financeSettingsSchema = z
  .object({
    version: z.number().int().min(0),
    companyName: z.string().trim().min(2).max(100),
    companyBps: z.number().int().min(0).max(10000),
    channelRules: z.record(saleChannel, rule).optional(),
    commissionBase: z.enum(["NET", "GROSS"]),
    gatewayBps: z.number().int().min(0).max(10000),
    gatewayFixedCents: money,
    payoutWeekday: z.number().int().min(0).max(6),
    withdrawalWeekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7)
      .refine((days) => new Set(days).size === days.length, "Selecione cada dia de saque uma vez.").optional(),
    clubRecipient: z.string().trim().max(200),
    clubPixKey: z.string().trim().max(200),
  })
  .strict();
export const payoutSchema = z
  .object({
    amountCents: money.min(1),
    expectedBalanceCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    transferredAt: z.iso.datetime({ offset: true }),
    reference: z.string().trim().min(5).max(100),
    recipient: z.string().trim().min(2).max(200),
    notes: z.string().trim().max(1000).default(""),
    transferVerified: z.literal(true),
    requestKey: z.string().min(16).max(80),
  })
  .strict();
export const companyTransferSchema = payoutSchema.omit({ recipient: true });
export const voidPayoutSchema = z
  .object({
    id: z.uuid(),
    reason: z.string().trim().min(10).max(500),
    confirmed: z.literal(true),
  })
  .strict();
export const legacyFinanceSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
    confirmed: z.literal(true),
  })
  .strict();
export const financeQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();
