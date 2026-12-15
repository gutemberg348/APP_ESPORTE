import { financeService } from "../services/finance.service.js";
import * as schema from "../validators/finance.js";
import { rulesForSettings } from "../lib/ticket-finance.js";
const query = (url) =>
  schema.financeQuerySchema.parse(Object.fromEntries(url.searchParams));
export const financeController = {
  settings: async () => {
    const settings = await financeService.settings();
    return { data: { ...settings, channelRules: rulesForSettings(settings) } };
  },
  saveSettings: async ({ user, body }) => ({
    data: await financeService.saveSettings(
      user.id,
      schema.financeSettingsSchema.parse(body),
    ),
  }),
  summary: async () => ({ data: await financeService.summary() }),
  previewCleanup: async () => ({ data: await financeService.previewCleanup() }),
  cleanupTestBalance: async ({ user, body }) => ({
    data: await financeService.cleanupDeletedTicketBalances(user.id, schema.cleanupTestBalanceSchema.parse(body)),
  }),
  adoptCounter: async ({ user, body }) => ({ data: await financeService.adoptCounterSale(user.id, schema.adoptCounterSchema.parse(body)) }),
  adoptManual: async ({ user, body }) => ({ data: await financeService.adoptManualSale(user.id, schema.adoptManualSchema.parse(body)) }),
  confirmFee: async ({ user, body }) => ({ data: await financeService.confirmFee(user.id, schema.confirmFeeSchema.parse(body)) }),
  receipts: async ({ url }) => ({
    data: await financeService.receipts(query(url)),
  }),
  refundCosts: async ({ url }) => ({
    data: await financeService.refundCosts(query(url)),
  }),
  payouts: async ({ url }) => ({
    data: await financeService.payouts(query(url)),
  }),
  payout: async ({ user, body }) => ({
    status: 201,
    data: await financeService.payout(user.id, schema.payoutSchema.parse(body)),
  }),
  recordCompanyTransfer: async ({ user, body }) => ({
    status: 201,
    data: await financeService.recordCompanyTransfer(user.id, schema.companyTransferSchema.parse(body)),
  }),
  voidPayout: async ({ user, body }) => ({
    data: await financeService.voidPayout(
      user.id,
      schema.voidPayoutSchema.parse(body),
    ),
  }),
  legacy: async ({ user, body }) => {
    const input = schema.legacyFinanceSchema.parse(body);
    return { data: await financeService.adoptLegacy(user.id, input.reason) };
  },
};
