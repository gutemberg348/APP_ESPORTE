export type SaleChannel = "ONLINE" | "COUNTER_CASH" | "COUNTER_CARD" | "COUNTER_PIX" | "TERMINAL_CARD" | "TERMINAL_PIX";
export type CommissionRule = { mode: "FIXED" | "PER_TICKET" | "PERCENT"; value: number; recipient: "COMPANY" | "CLUB" };
export interface FinancialSettings {
  id: string;
  companyName: string;
  companyBps: number;
  channelRules: Record<SaleChannel, CommissionRule>;
  commissionBase: "NET" | "GROSS";
  gatewayBps: number;
  gatewayFixedCents: number;
  payoutWeekday: number;
  withdrawalWeekdays: number[];
  clubRecipient: string;
  clubPixKey: string;
  version: number;
  updatedAt: string;
}
export interface ClubPayout {
  id: string;
  direction: 'TO_CLUB' | 'TO_COMPANY';
  amountCents: number;
  balanceBeforeCents: number;
  recipient: string;
  reference: string;
  transferredAt: string;
  notes: string;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  actor?: { name: string; email: string };
  withdrawal?: { id: string } | null;
}
export type WithdrawalStatus = 'PENDING' | 'SENT' | 'CANCELED' | 'VOIDED';
export interface WithdrawalRequest { id: string; amountCents: number; recipient: string; pixKey: string; notes: string; status: WithdrawalStatus; version: number; payoutId: string | null; createdAt: string; resolvedAt: string | null; resolutionReason: string | null; actor: { name: string; email: string }; payout: { id: string; reference: string; transferredAt: string; voidedAt: string | null } | null; _count: { attachments: number } }
export interface WithdrawalSummary extends Pick<FinancialSummary,
  'grossCents' | 'refundedCents' | 'gatewayFeeCents' | 'companyCents' | 'clubEarnedCents'
  | 'availableCents' | 'totalSentCents' | 'outstandingCents'
  | 'directClubReceipts' | 'grossReceivedByClubCents' | 'clubShareOnReceiptsCents'
  | 'clubRefundedCents' | 'clubGatewayFeeCents' | 'commissionOnClubReceiptsCents'
  | 'totalPaidToCompanyCents' | 'companyDueCents' | 'companyCollectibleCents'
> {
  availableToRequestCents: number;
  pendingCents: number;
  pendingCount: number;
  withdrawalWeekdays: number[];
  canRequestToday: boolean;
  nextRequestDate: string | null;
}
export type ReceiptParent = { withdrawalId: string; payoutId?: never } | { payoutId: string; withdrawalId?: never };
export interface PayoutAttachment { id: string; name: string; mimeType: string; byteLength: number; sha256: string; createdAt: string; removedAt: string | null; removalReason: string | null }
export interface FinancialSummary {
  legacyManualSales: { id: string; reference: string; amountCents: number; ticket: { match: { homeTeam: string; awayTeam: string } } }[];
  legacyCounterSales: { id: string; metodoBalcao: string | null; valorTotalCentavos: number; criadoEm: string; partida: { timeMandante: string; timeVisitante: string } }[];
  commissionOnClubReceiptsCents: number;
  directClubReceipts: boolean;
  grossReceivedByClubCents: number;
  clubRefundedCents: number;
  clubGatewayFeeCents: number;
  clubShareOnReceiptsCents: number;
  totalPaidToCompanyCents: number;
  companyDueCents: number;
  companyCollectibleCents: number;
  grossCents: number;
  refundedCents: number;
  gatewayFeeCents: number;
  companyCents: number;
  clubEarnedCents: number;
  totalSentCents: number;
  outstandingCents: number;
  availableCents: number;
  pendingFeeCount: number;
  blockedCount: number;
  legacyCount: number;
  legacyGrossCents: number;
  schedule: { due: boolean; scheduledDay: string; nextDay: string };
  lastPayout: ClubPayout | null;
  serverTime: string;
}
export interface TicketFinancial {
  counterOrder?: { id: string; partida: { timeMandante: string; timeVisitante: string } } | null;
  id: string;
  policy: {
    channel?: SaleChannel;
    companyFixedCents?: number;
    companyUnitCents?: number;
    saleQuantity?: number;
    recipient?: "COMPANY" | "CLUB";
    companyBps: number;
    commissionBase: "NET" | "GROSS";
    settingsVersion: number;
  };
  grossCents: number;
  refundedCents: number;
  gatewayFeeCents: number;
  feeSource: "PROVIDER" | "MANUAL" | "ESTIMATED";
  companyCents: number;
  clubCents: number;
  blocked: boolean;
  balanceExclusionId?: string | null;
  version: number;
  createdAt: string;
  payment?: {
    method: string;
    reference: string;
    confirmedAt: string;
    ticket: {
      id: string;
      quantity: number;
      match: { homeTeam: string; awayTeam: string };
      user: { name: string; email: string };
    };
  };
}
export interface TestBalancePreview {
  revision: string;
  count: number;
  grossCents: number;
  companyCents: number;
  clubCents: number;
}
