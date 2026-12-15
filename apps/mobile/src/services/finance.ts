import type {
  FinancialSettings,
  SaleChannel,
  FinancialSummary,
  ClubPayout,
  TicketFinancial,
  TestBalancePreview,
} from "@nacional/shared/finance";
import { request } from "./api";
type TransferInput = {
  amountCents: number;
  expectedBalanceCents: number;
  reference: string;
  transferredAt: string;
  notes: string;
  transferVerified: true;
  requestKey: string;
};
export const financeApi = {
  adoptSale: (token: string, source: "manual" | "counter", id: string, channel: SaleChannel, reason: string, feeCents?: number) =>
    request("/admin/finance/legacy/" + source, { token, method: "POST", body: { id, channel, reason, feeCents } }),
  confirmFee: (token: string, id: string, version: number, feeCents: number) =>
    request("/admin/finance/receipts/fee", { token, method: "POST", body: { id, version, feeCents } }),
  settings: (token: string) =>
    request<FinancialSettings>("/admin/finance/settings", { token }),
  saveSettings: (
    token: string,
    body: Omit<FinancialSettings, "id" | "updatedAt">,
  ) =>
    request<FinancialSettings>("/admin/finance/settings", {
      token,
      method: "PUT",
      body,
    }),
  summary: (token: string) =>
    request<FinancialSummary>("/admin/finance/summary", { token }),
  previewCleanup: (token: string) =>
    request<TestBalancePreview>("/admin/finance/test-balance", { token }),
  cleanupTestBalance: (token: string, revision: string, reason: string) =>
    request<{ excluded: number }>("/admin/finance/test-balance", {
      token, method: "POST", body: { revision, reason, confirmed: true },
    }),
  receipts: (token: string, filters: Record<string, string>) =>
    request<{ items: TicketFinancial[]; total: number }>(
      `/admin/finance/receipts?${new URLSearchParams(filters)}`,
      { token },
    ),
  payouts: (token: string, filters: Record<string, string>) =>
    request<{ items: ClubPayout[]; total: number }>(
      `/admin/finance/payouts?${new URLSearchParams(filters)}`,
      { token },
    ),
  refundCosts: (token: string, filters: Record<string, string>) =>
    request<{
      items: {
        id: string;
        grossCents: number;
        refundedCents: number;
        gatewayFeeCents: number;
        createdAt: string;
        intent: { providerReference: string; ticketId: string };
      }[];
      total: number;
    }>(`/admin/finance/refund-costs?${new URLSearchParams(filters)}`, {
      token,
    }),
  payout: (
    token: string,
    body: TransferInput & { recipient: string },
  ) =>
    request<ClubPayout>("/admin/finance/payouts", {
      token,
      method: "POST",
      body,
    }),
  recordCompanyTransfer: (token: string, body: TransferInput) =>
    request<ClubPayout>("/admin/finance/company-transfers", { token, method: "POST", body }),
  voidPayout: (token: string, id: string, reason: string) =>
    request<ClubPayout>("/admin/finance/payouts/void", {
      token,
      method: "POST",
      body: { id, reason, confirmed: true },
    }),
  adoptLegacy: (token: string, reason: string) =>
    request<{ adopted: number }>("/admin/finance/legacy", {
      token,
      method: "POST",
      body: { reason, confirmed: true },
    }),
};
