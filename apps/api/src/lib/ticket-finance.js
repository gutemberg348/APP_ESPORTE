import { z } from "zod";
import { AppError } from "./errors.js";
import { saleChannel } from "../validators/finance.js";
export const DEFAULT_FINANCIAL_POLICY = {
  companyBps: 1000,
  commissionBase: "NET",
  gatewayBps: 0,
  gatewayFixedCents: 0,
  settingsVersion: 0,
};
export const policySchema = z
  .object({
    companyBps: z.number().int().min(0).max(10000),
    commissionBase: z.enum(["NET", "GROSS"]),
    gatewayBps: z.number().int().min(0).max(10000),
    gatewayFixedCents: z.number().int().min(0).max(100000000),
    settingsVersion: z.number().int().min(0),
    channel: saleChannel.optional(),
    companyFixedCents: z.number().int().min(0).max(100000000).optional(),
    companyUnitCents: z.number().int().min(0).max(100000000).optional(),
    saleQuantity: z.number().int().positive().optional(),
    recipient: z.enum(["COMPANY", "CLUB"]).optional(),
  })
  .strict();
export function rulesForSettings(settings) {
  return settings.channelRules ?? Object.fromEntries(saleChannel.options.map(channel => [
    channel, {
      mode: "PERCENT", value: settings.companyBps,
      recipient: ["COUNTER_CASH", "COUNTER_CARD", "TERMINAL_CARD"].includes(channel) ? "CLUB" : "COMPANY",
    },
  ]));
}
export async function captureFinancialPolicy(tx, channel = "ONLINE") {
  const settings = await tx.financialSettings.upsert({
    where: { id: "main" }, create: { id: "main" }, update: {},
  });
  const rule = rulesForSettings(settings)[channel];
  return {
    channel,
    recipient: rule.recipient,
    companyBps: rule.mode === "PERCENT" ? rule.value : 0,
    ...(rule.mode === "FIXED" && { companyFixedCents: rule.value }),
    ...(rule.mode === "PER_TICKET" && { companyUnitCents: rule.value }),
    commissionBase: settings.commissionBase,
    gatewayBps: settings.gatewayBps,
    gatewayFixedCents: settings.gatewayFixedCents,
    settingsVersion: settings.version,
  };
}
export function calculateTicketAllocation(
  grossCents,
  refundedCents,
  gatewayFeeCents,
  inputPolicy,
) {
  const policy = policySchema.parse(inputPolicy);
  if (
    ![grossCents, refundedCents, gatewayFeeCents].every(
      (value) =>
        Number.isSafeInteger(value) && value >= 0 && value <= 2147483647,
    ) ||
    refundedCents > grossCents
  )
    throw new AppError(
      409,
      "FINANCIAL_INVALID_AMOUNT",
      "Valores financeiros inconsistentes.",
    );
  const remaining = grossCents - refundedCents,
    net = remaining - gatewayFeeCents;
  const base = policy.commissionBase === "NET" ? Math.max(0, net) : remaining;
  const fixedCents = policy.companyUnitCents === undefined ? policy.companyFixedCents
    : policy.companyUnitCents * z.number().int().positive().parse(policy.saleQuantity);
  const companyCents = fixedCents === undefined
    ? Math.floor((base * policy.companyBps + 5000) / 10000)
    : Math.min(fixedCents, base),
    clubCents = net - companyCents;
  return {
    grossCents,
    refundedCents,
    gatewayFeeCents,
    companyCents,
    clubCents,
  };
}
// Call only inside the transaction that confirms payment/refund. Deltas are immutable.
export async function recordTicketFinancial(
  tx,
  ticket,
  {
    providerNetCents,
    manualFeeCents,
    blocked = false,
    reason = "Conciliação financeira",
  } = {},
) {
  const payment =
    ticket.payment ||
    (await tx.ticketPayment.findUnique({ where: { ticketId: ticket.id } }));
  if (!payment || payment.amountCents === 0) return null;
  const previous = await tx.ticketFinancial.findUnique({
    where: { paymentId: payment.id },
  });
  // Older receipts have no agreed policy: report them separately, never invent a 10% allocation.
  if (!previous && !ticket.financialPolicy) return null;
  const policy = policySchema.parse(previous?.policy || ticket.financialPolicy);
  if (!previous && policy.companyUnitCents !== undefined) policy.saleQuantity = ticket.quantity;
  let feeSource =
    previous?.feeSource ||
    (payment.method === "MANUAL" ? "MANUAL" : "ESTIMATED");
  let fee =
    previous?.gatewayFeeCents ??
    (payment.method === "MANUAL"
      ? 0
      : Math.floor((payment.amountCents * policy.gatewayBps + 5000) / 10000) +
        policy.gatewayFixedCents);
  if (providerNetCents !== undefined && providerNetCents !== null) {
    if (
      !Number.isSafeInteger(providerNetCents) ||
      providerNetCents < 0 ||
      providerNetCents > payment.amountCents
    )
      throw new AppError(
        409,
        "FINANCIAL_PROVIDER_MISMATCH",
        "O líquido do gateway é incompatível com o recebimento.",
      );
    fee = payment.amountCents - providerNetCents;
    feeSource = "PROVIDER";
  } else if (manualFeeCents !== undefined) {
    fee = manualFeeCents;
    feeSource = "MANUAL";
  }
  return saveAllocation(tx, { paymentId: payment.id }, previous, policy,
    payment.amountCents, payment.refundedCents || 0, fee, feeSource, blocked, reason);
}

export async function recordCounterFinancial(tx, order, reversal) {
  if (!order.financialPolicy || !order.valorTotalCentavos) return;
  const source = { counterOrderId: order.id };
  const previous = await tx.ticketFinancial.findUnique({ where: source });
  // A late Pix on an expired reservation never issued a paid ticket.
  if (reversal && !previous) return;
  const policy = policySchema.parse(previous?.policy ?? order.financialPolicy);
  if (!previous && policy.companyUnitCents !== undefined)
    policy.saleQuantity = await tx.ingressoV1.count({ where: { pedidoId: order.id } });
  const cash = order.metodoBalcao === "CASH";
  const fee = previous?.gatewayFeeCents ?? (cash ? 0 : Math.round(order.valorTotalCentavos * policy.gatewayBps / 10000) + policy.gatewayFixedCents);
  return saveAllocation(tx, source, previous, policy, order.valorTotalCentavos, reversal?.refundedCents ?? 0,
    fee, previous?.feeSource ?? (cash ? "MANUAL" : "ESTIMATED"), reversal?.blocked ?? false, "Conciliação da bilheteria");
}

export async function reconcileEstimatedFee(tx, { id, version, feeCents }) {
  const row = await tx.ticketFinancial.findUnique({ where: { id } });
  if (!row || row.version !== version || row.feeSource !== "ESTIMATED")
    throw new AppError(409, "RECEIPT_CHANGED", "O recebimento mudou. Atualize a lista antes de conferir.");
  if (feeCents > row.grossCents)
    throw new AppError(422, "INVALID_FEE", "A tarifa não pode ultrapassar o valor recebido.");
  const source = row.paymentId ? { paymentId: row.paymentId } : { counterOrderId: row.counterOrderId };
  return saveAllocation(tx, source, row, row.policy, row.grossCents, row.refundedCents,
    feeCents, "MANUAL", row.blocked, "Tarifa conferida no extrato");
}

async function saveAllocation(tx, source, previous, policy, gross, refunded, fee, feeSource, blocked, reason) {
  const values = calculateTicketAllocation(
    gross,
    refunded,
    fee,
    policy,
  );
  const data = { ...values, feeSource, blocked };
  if (
    previous &&
    Object.entries(data).every(([field, value]) => previous[field] === value)
  )
    return previous;
  const current = previous
    ? await tx.ticketFinancial.update({
        where: { id: previous.id },
        data: { ...data, version: { increment: 1 } },
      })
    : await tx.ticketFinancial.create({
        data: { ...data, ...source, policy, heldByClub: policy.recipient === "CLUB" },
      });
  await tx.ticketFinancialEntry.create({
    data: {
      financialId: current.id,
      revision: current.version,
      grossDeltaCents: values.grossCents - (previous?.grossCents || 0),
      refundedDeltaCents: values.refundedCents - (previous?.refundedCents || 0),
      gatewayDeltaCents:
        values.gatewayFeeCents - (previous?.gatewayFeeCents || 0),
      companyDeltaCents: values.companyCents - (previous?.companyCents || 0),
      clubDeltaCents: values.clubCents - (previous?.clubCents || 0),
      reason,
    },
  });
  return current;
}
