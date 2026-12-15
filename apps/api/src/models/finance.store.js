import { createHash } from "node:crypto";
import { serializable, clubDay } from "../lib/business-rules.js";
import { AppError } from "../lib/errors.js";
import {
  captureFinancialPolicy,
  recordCounterFinancial,
  reconcileEstimatedFee,
  recordTicketFinancial,
} from "../lib/ticket-finance.js";
const error = (code, message) => new AppError(409, code, message);
const sum = (row, key) => row._sum[key] || 0;
const inBalance = { balanceExclusionId: null };
const cleanupCandidates = {
  ...inBalance,
  blocked: false,
  OR: [
    { payment: { ticket: { deletedAt: { not: null } } } },
    { counterOrder: { ingressos: { some: {}, every: { deletedAt: { not: null } } } } },
  ],
};

async function cleanupPreview(tx) {
  const rows = await tx.ticketFinancial.findMany({
    where: cleanupCandidates,
    select: { id: true, version: true, grossCents: true, companyCents: true, clubCents: true },
    orderBy: { id: "asc" },
  });
  return {
    revision: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    count: rows.length,
    grossCents: rows.reduce((total, row) => total + row.grossCents, 0),
    clubCents: rows.reduce((total, row) => total + row.clubCents, 0),
    companyCents: rows.reduce((total, row) => total + row.companyCents, 0),
  };
}
const oldCounterSale = { statusPagamento: "PAGO", valorTotalCentavos: { gt: 0 }, financial: { is: null }, ingressos: { some: {} } };
const oldManualReceipt = { method: "MANUAL", amountCents: { gt: 0 }, financial: { is: null } };
const legacyMethods = { COUNTER_CASH: "CASH", COUNTER_CARD: "CARD", TERMINAL_CARD: "PAGBANK", COUNTER_PIX: "PIX", TERMINAL_PIX: "PIX" };
const jsonPayout = (row) => ({
  ...row,
  balanceBeforeCents: Number(row.balanceBeforeCents),
});
export function nextPayoutDate(
  weekday,
  lastPaidAt,
  now = new Date(),
  firstCreditAt,
) {
  const day = clubDay(now),
    today = new Date(`${day}T12:00:00Z`),
    delta = (today.getUTCDay() - weekday + 7) % 7;
  const lastScheduled = new Date(today.getTime() - delta * 86400000)
    .toISOString()
    .slice(0, 10);
  const paidDay = lastPaidAt ? clubDay(lastPaidAt) : null;
  const firstDay = firstCreditAt ? clubDay(firstCreditAt) : null;
  return {
    due:
      (!firstDay || firstDay <= lastScheduled) &&
      (!paidDay || paidDay < lastScheduled),
    scheduledDay: lastScheduled,
    nextDay: new Date(
      today.getTime() + ((weekday - today.getUTCDay() + 7) % 7 || 7) * 86400000,
    )
      .toISOString()
      .slice(0, 10),
  };
}
export function createFinanceStore(client, { now = () => new Date(), directClubReceipts = false } = {}) {
  const settings = (tx = client) =>
    tx.financialSettings.upsert({
      where: { id: "main" },
      create: { id: "main" },
      update: {},
    });
  async function balances(tx) {
    const totals = await tx.ticketFinancial.aggregate({
      where: inBalance,
      _sum: {
        grossCents: true,
        refundedCents: true,
        gatewayFeeCents: true,
        companyCents: true,
        clubCents: true,
      },
    });
    const ready = await tx.ticketFinancial.aggregate({
      where: { ...inBalance, heldByClub: false, blocked: false },
      _sum: { clubCents: true },
    });
    const clubReceipts = await tx.ticketFinancial.aggregate({
      where: { ...inBalance, heldByClub: true },
      _sum: { grossCents: true, refundedCents: true, gatewayFeeCents: true, clubCents: true, companyCents: true },
    });
    const blockedClubReceipts = await tx.ticketFinancial.aggregate({
      where: { ...inBalance, heldByClub: true, blocked: true },
      _sum: { companyCents: true },
    });
    const transfers = await tx.clubPayout.groupBy({
      by: ["direction"],
      where: { voidedAt: null },
      _sum: { amountCents: true },
    });
    const unissued = await tx.ticketRefundCost.aggregate({
      _sum: { grossCents: true, refundedCents: true, gatewayFeeCents: true },
    });
    const unissuedFeeCents = sum(unissued, "gatewayFeeCents");
    const totalSentCents = transfers.find((row) => row.direction === "TO_CLUB")?._sum.amountCents ?? 0;
    const totalPaidToCompanyCents = transfers.find((row) => row.direction === "TO_COMPANY")?._sum.amountCents ?? 0;
    const clubEarnedCents = sum(totals, "clubCents") - unissuedFeeCents;
    const clubShareOnReceiptsCents = sum(clubReceipts, "clubCents");
    const payable = clubEarnedCents - clubShareOnReceiptsCents;
    const commissionOnClubReceiptsCents = sum(clubReceipts, "companyCents");
    const deductions = totalSentCents + commissionOnClubReceiptsCents - totalPaidToCompanyCents;
    const outstandingCents = payable - deductions;
    return {
      directClubReceipts,
      grossCents: sum(totals, "grossCents") + sum(unissued, "grossCents"),
      refundedCents:
        sum(totals, "refundedCents") + sum(unissued, "refundedCents"),
      gatewayFeeCents: sum(totals, "gatewayFeeCents") + unissuedFeeCents,
      companyCents: sum(totals, "companyCents"),
      clubEarnedCents,
      totalSentCents,
      commissionOnClubReceiptsCents,
      grossReceivedByClubCents: sum(clubReceipts, "grossCents"),
      clubRefundedCents: sum(clubReceipts, "refundedCents"),
      clubGatewayFeeCents: sum(clubReceipts, "gatewayFeeCents"),
      clubShareOnReceiptsCents,
      totalPaidToCompanyCents,
      companyDueCents: Math.max(0, -outstandingCents),
      companyCollectibleCents: Math.max(0, -outstandingCents - sum(blockedClubReceipts, "companyCents")),
      outstandingCents,
      availableCents: Math.max(
        0,
        Math.min(payable, sum(ready, "clubCents") - unissuedFeeCents) -
          deductions,
      ),
    };
  }
  async function payoutTransaction(tx, actorId, input, withdrawalId, direction = "TO_CLUB") {
    const collecting = direction === "TO_COMPANY";
    const hashedInput = collecting ? { ...input, direction } : withdrawalId ? { ...input, withdrawalId } : input;
    const requestHash = createHash("sha256")
      .update(JSON.stringify(hashedInput))
      .digest("hex");
    const previous = await tx.clubPayout.findUnique({
      where: { requestKey: input.requestKey },
    });
    if (previous) {
      if (previous.requestHash !== requestHash || previous.actorId !== actorId)
        throw error(
          "PAYOUT_KEY_CONFLICT",
          "Essa operação já foi registrada com outros dados.",
        );
      return jsonPayout(previous);
    }
    if (collecting && !directClubReceipts)
      throw error("COMPANY_SETTLEMENT_DISABLED", "O registro de repasses à empresa está disponível no modo PagBank.");
    if (new Date(input.transferredAt) > now())
      throw error(
        "PAYOUT_FUTURE",
        "Registre somente uma transferência já realizada.",
      );
    const balance = await balances(tx);
    const allowedCents = collecting ? balance.companyCollectibleCents : balance.availableCents;
    if (allowedCents !== input.expectedBalanceCents)
      throw error(
        "PAYOUT_BALANCE_CHANGED",
        "O saldo mudou. Confira os valores atualizados antes de registrar.",
      );
    if (input.amountCents > allowedCents)
      throw error(
        "PAYOUT_OVER_BALANCE",
        collecting ? "O repasse não pode ultrapassar o valor a receber pela empresa." : "O repasse não pode ultrapassar o saldo liberado do time.",
      );
    if (!collecting) {
      const reserved = await tx.withdrawalRequest.aggregate({
        where: {
          status: "PENDING",
          ...(withdrawalId ? { id: { not: withdrawalId } } : {}),
        },
        _sum: { amountCents: true },
      });
      if (input.amountCents > allowedCents - sum(reserved, "amountCents"))
        throw error(
          "PAYOUT_RESERVED",
          "Parte desse saldo já está comprometida com outros pedidos de saque. Confira os pedidos pendentes.",
        );
    }
    const row = await tx.clubPayout.create({
      data: {
        actorId,
        requestKey: input.requestKey,
        requestHash,
        direction,
        amountCents: input.amountCents,
        balanceBeforeCents: BigInt(allowedCents),
        reference: input.reference,
        recipient: collecting ? (await settings(tx)).companyName : input.recipient,
        transferredAt: new Date(input.transferredAt),
        notes: input.notes,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: collecting ? "COMPANY_COMMISSION_TRANSFER_RECORDED" : "CLUB_PAYOUT_RECORDED",
        entityId: row.id,
        details: {
          amountCents: input.amountCents,
          reference: input.reference,
          balanceBeforeCents: allowedCents,
          balanceAfterCents: allowedCents - input.amountCents,
        },
      },
    });
    return jsonPayout(row);
  }
  return {
    balancesInTransaction: balances,
    previewCleanup() {
      return cleanupPreview(client);
    },
    cleanupDeletedTicketBalances(actorId, { revision, reason }) {
      return serializable(client, async tx => {
        const preview = await cleanupPreview(tx);
        if (preview.count === 0) return { excluded: 0 };
        if (revision !== preview.revision) {
          throw error("BALANCE_CLEANUP_CHANGED", "Os valores mudaram. Reabra a limpeza para conferir os totais.");
        }
        const before = await balances(tx);
        const log = await tx.auditLog.create({ data: {
          actorId, action: "TICKET_TEST_BALANCE_EXCLUDED", entityId: "main", details: { reason, ...preview },
        } });
        const { count } = await tx.ticketFinancial.updateMany({ where: cleanupCandidates, data: {
          balanceExclusionId: log.id,
        } });
        const after = await balances(tx);
        const held = await tx.withdrawalRequest.aggregate({ where: { status: "PENDING" }, _sum: { amountCents: true } });
        if (after.availableCents < before.availableCents && after.availableCents < sum(held, "amountCents")) {
          throw error("BALANCE_CLEANUP_RESERVED", "Há pedidos em análise que ficariam sem cobertura. Confira os pedidos antes de limpar os valores.");
        }
        if (after.outstandingCents < Math.min(0, before.outstandingCents)) {
          throw error("BALANCE_CLEANUP_DEBIT", "A limpeza criaria um débito para o time. Confira os repasses e as comissões antes de continuar.");
        }
        return { excluded: count };
      });
    },
    adoptManualSale(actorId, { id, channel, reason, feeCents }) {
      return serializable(client, async tx => {
        const payment = await tx.ticketPayment.findFirst({ where: { ...oldManualReceipt, id } });
        if (!payment) throw error("LEGACY_SALE_CHANGED", "O recebimento já foi conciliado ou mudou de situação.");
        if (feeCents > payment.amountCents) throw error("INVALID_FEE", "A tarifa não pode ultrapassar o valor recebido.");
        const financialPolicy = await captureFinancialPolicy(tx, channel);
        const ticket = await tx.ticket.update({ where: { id: payment.ticketId }, data: { financialPolicy } });
        await recordTicketFinancial(tx, { ...ticket, payment }, { reason, manualFeeCents: feeCents });
        await tx.auditLog.create({ data: { actorId, action: "LEGACY_MANUAL_FINANCE_ADOPTED", entityId: id, details: { channel, reason, feeCents } } });
        return { id };
      });
    },
    adoptCounterSale(actorId, { id, channel, reason }) {
      return serializable(client, async tx => {
        const order = await tx.pedidoIngressoV1.findFirst({ where: { ...oldCounterSale, id } });
        if (!order) throw error("LEGACY_SALE_CHANGED", "Esse pedido já foi conciliado ou mudou de situação.");
        const method = legacyMethods[channel];
        if (!method || (order.metodoBalcao && order.metodoBalcao !== method))
          throw error("LEGACY_METHOD_MISMATCH", "Selecione o meio de pagamento registrado na venda.");
        const saved = await tx.pedidoIngressoV1.update({ where: { id }, data: {
          metodoBalcao: method, financialPolicy: await captureFinancialPolicy(tx, channel),
        } });
        await recordCounterFinancial(tx, saved);
        await tx.auditLog.create({ data: { actorId, action: "LEGACY_COUNTER_FINANCE_ADOPTED", entityId: id, details: { channel, reason } } });
        return { id };
      });
    },
    confirmFee(actorId, input) {
      return serializable(client, async tx => {
        const row = await reconcileEstimatedFee(tx, input);
        await tx.auditLog.create({ data: { actorId, action: "TICKET_FEE_CONFIRMED", entityId: row.id, details: input } });
        return row;
      });
    },
    settings,
    saveSettings(actorId, { version, ...data }) {
      return serializable(client, async (tx) => {
        const current = await settings(tx);
        if (current.version !== version)
          throw error(
            "FINANCE_SETTINGS_CHANGED",
            "As configurações mudaram. Atualize a página antes de salvar.",
          );
        if (current.channelRules && !data.channelRules && current.companyBps !== data.companyBps)
          throw error("FINANCE_RULES_REQUIRED", "Atualize o painel para editar a comissão por canal.");
        if (data.channelRules) {
          const online = data.channelRules.ONLINE;
          data.companyBps = online.mode === "PERCENT" ? online.value : 0;
        }
        const saved = await tx.financialSettings.update({
          where: { id: "main" },
          data: { ...data, version: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: "FINANCE_SETTINGS_UPDATED",
            entityId: "main",
            details: {
              before: {
                companyBps: current.companyBps,
                channelRules: current.channelRules,
                commissionBase: current.commissionBase,
                gatewayBps: current.gatewayBps,
                gatewayFixedCents: current.gatewayFixedCents,
                withdrawalWeekdays: current.withdrawalWeekdays,
              },
              after: data,
            },
          },
        });
        return saved;
      });
    },
    summary() {
      return client.$transaction(
        async (tx) => {
          const config = await settings(tx),
            totals = await balances(tx);
          const last = await tx.clubPayout.findFirst({
            where: { voidedAt: null, direction: "TO_CLUB" },
            orderBy: { transferredAt: "desc" },
          });
          const first = await tx.ticketFinancial.findFirst({
            where: inBalance,
            orderBy: { createdAt: "asc" },
            select: { createdAt: true },
          });
          const pendingFeeCount = await tx.ticketFinancial.count({
            where: { ...inBalance, feeSource: "ESTIMATED" },
          });
          const blockedCount = await tx.ticketFinancial.count({
            where: { ...inBalance, blocked: true },
          });
          const legacy = await tx.ticketPayment.aggregate({
            where: { amountCents: { gt: 0 }, method: { not: "MANUAL" }, financial: { is: null } },
            _sum: { amountCents: true },
            _count: { id: true },
          });
          return {
            ...totals,
            legacyManualSales: await tx.ticketPayment.findMany({ where: oldManualReceipt, take: 20,
              orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
              select: { id: true, reference: true, amountCents: true, ticket: { select: { match: { select: { homeTeam: true, awayTeam: true } } } } },
            }),
            legacyCounterSales: await tx.pedidoIngressoV1.findMany({ where: oldCounterSale, take: 20,
              orderBy: [{ criadoEm: "asc" }, { id: "asc" }],
              select: { id: true, metodoBalcao: true, valorTotalCentavos: true, criadoEm: true, partida: { select: { timeMandante: true, timeVisitante: true } } },
            }),
            pendingFeeCount,
            blockedCount,
            legacyCount: legacy._count.id,
            legacyGrossCents: sum(legacy, "amountCents"),
            schedule: nextPayoutDate(
              config.payoutWeekday,
              last?.transferredAt,
              now(),
              first?.createdAt,
            ),
            lastPayout: last ? jsonPayout(last) : null,
            serverTime: now(),
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
    async receipts(query) {
      const [items, total] = await Promise.all([
        client.ticketFinancial.findMany({
          include: {
            counterOrder: { select: { id: true, partida: { select: { timeMandante: true, timeVisitante: true } } } },
            payment: {
              include: {
                ticket: {
                  select: {
                    id: true,
                    quantity: true,
                    match: { select: { homeTeam: true, awayTeam: true } },
                    user: { select: { name: true, email: true } },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: query.limit,
          skip: query.offset,
        }),
        client.ticketFinancial.count(),
      ]);
      return { items, total };
    },
    async payouts(query) {
      const [items, total] = await Promise.all([
        client.clubPayout.findMany({
          include: {
            actor: { select: { name: true, email: true } },
            withdrawal: { select: { id: true } },
          },
          orderBy: { createdAt: "desc" },
          take: query.limit,
          skip: query.offset,
        }),
        client.clubPayout.count(),
      ]);
      return { items: items.map(jsonPayout), total };
    },
    async refundCosts(query) {
      const [items, total] = await Promise.all([
        client.ticketRefundCost.findMany({
          include: {
            intent: { select: { providerReference: true, ticketId: true } },
          },
          orderBy: { createdAt: "desc" },
          take: query.limit,
          skip: query.offset,
        }),
        client.ticketRefundCost.count(),
      ]);
      return { items, total };
    },
    payoutInTransaction: payoutTransaction,
    payout(actorId, input) {
      return serializable(client, (tx) =>
        payoutTransaction(tx, actorId, input),
      );
    },
    recordCompanyTransfer(actorId, input) {
      return serializable(client, (tx) => payoutTransaction(tx, actorId, input, null, "TO_COMPANY"));
    },
    voidPayout(actorId, { id, reason }) {
      return serializable(client, async (tx) => {
        const row = await tx.clubPayout.findUnique({ where: { id } });
        if (!row)
          throw new AppError(
            404,
            "PAYOUT_NOT_FOUND",
            "Repasse não encontrado.",
          );
        if (row.voidedAt) return jsonPayout(row);
        const updated = await tx.clubPayout.update({
          where: { id },
          data: { voidedAt: now(), voidReason: reason },
        });
        await tx.withdrawalRequest.updateMany({
          where: { payoutId: id, status: "SENT" },
          data: {
            status: "VOIDED",
            resolutionReason: reason,
            resolvedAt: now(),
            version: { increment: 1 },
          },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: "CLUB_PAYOUT_RECORD_VOIDED",
            entityId: id,
            details: {
              reason,
              amountCents: row.amountCents,
              direction: row.direction,
              reference: row.reference,
            },
          },
        });
        return jsonPayout(updated);
      });
    },
    adoptLegacy(actorId, reason) {
      return serializable(client, async (tx) => {
        const policy = await captureFinancialPolicy(tx),
          rows = await tx.ticket.findMany({
            where: {
              payment: {
                is: { amountCents: { gt: 0 }, method: { not: "MANUAL" }, financial: { is: null } },
              },
            },
            include: { payment: true, paymentIntents: true },
            take: 100,
          });
        for (const ticket of rows) {
          await tx.ticket.update({
            where: { id: ticket.id },
            data: { financialPolicy: policy },
          });
          const intent = ticket.paymentIntents.find(
            (item) =>
              ticket.payment.reference === `${(item.provider || 'asaas').toUpperCase()}:${item.providerReference}`,
          );
          await recordTicketFinancial(
            tx,
            { ...ticket, financialPolicy: policy },
            {
              providerNetCents:
                ["ASAAS", "SICREDI", "PAGBANK"].includes(ticket.payment.method)
                  ? intent?.netCents
                  : undefined,
              blocked: Boolean(
                intent?.refundRequestedAt &&
                  ticket.payment.refundedCents < ticket.payment.amountCents,
              ),
              reason: "Adoção explícita da regra para recebimento histórico",
            },
          );
        }
        await tx.auditLog.create({
          data: {
            actorId,
            action: "LEGACY_TICKET_FINANCE_ADOPTED",
            entityId: "main",
            details: { reason, count: rows.length, policy },
          },
        });
        return { adopted: rows.length };
      });
    },
  };
}
