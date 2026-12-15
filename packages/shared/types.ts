export type Tab = 'home' | 'news' | 'card' | 'shop' | 'fanzone' | 'benefits' | 'profile';

export type NewsContentBlock =
  | { type: 'paragraph' | 'heading'; text: string }
  | { type: 'image'; url: string; caption: string };

export interface NewsFields {
  title: string;
  summary: string;
  body: string;
  imageUrl: string | null;
  videoUrl: string | null;
  contentBlocks?: NewsContentBlock[];
}

export interface NewsPreview extends Omit<NewsFields, 'body' | 'contentBlocks'> {
  id: string;
  publishedAt: string;
}

export interface NewsArticle extends NewsPreview {
  body: string;
  contentBlocks?: NewsContentBlock[];
}

export interface AdminNewsArticle extends NewsFields {
  id: string;
  version: number;
  publishedAt: string | null;
}
export interface Preferences { family: boolean; personalize: boolean; notifications: boolean; ranking: boolean }
export interface AuthTokens {
  accessToken: string; refreshToken: string; accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string; expiresIn: number; tokenType: 'Bearer';
}
export interface AuthResponse extends AuthTokens { member: Member }
export interface AuthSession { id: string; createdAt: string; lastUsedAt: string; expiresAt: string; current: boolean }
export interface Member {
  hasPurchaseCpf?: boolean;
  id: string;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN' | 'OWNER' | 'GATE' | 'CASHIER' | 'TICKET_SELLER';
  active: boolean;
  avatar: string | null;
  points: number;
  city: string;
  contact: string;
  preferences: Preferences;
  schoolInterested: boolean;
  membership: {
    memberId: string;
    status: 'ACTIVE' | 'PENDING' | 'EXPIRED';
    validUntil: string;
    plan: { name: string; discountPercent: number; priceCents: number };
  } | null;
}
export interface Sector { id: string; name: string; priceCents: number; capacity?: number; available?: number; salesEnabled?: boolean }
export interface AdminAccount extends Member { role: Exclude<Member['role'], 'OWNER'>; updatedAt: string }
export interface Match {
  partidaV1Id?: string | null;
  id: string;
  serverTime?: string;
  homeTeam: string;
  awayTeam: string;
  startsAt: string;
  stadium: string;
  competition: string;
  isHome: boolean;
  published?: boolean;
  salesEnabled?: boolean;
  salesOpenAt?: string | null;
  salesCloseAt?: string | null;
  entryEnabled?: boolean;
  gateOpenAt?: string | null;
  gateCloseAt?: string | null;
  sectors: Sector[];
}
export interface PartnerBenefit { id: string; title: string; description: string; conditions: string; startsAt: string | null; endsAt: string | null; active?: boolean; updatedAt?: string }
export interface Partner { id: string; name: string; discount: string; category: string; icon?: string; description?: string; conditions?: string; location?: string; contact?: string; website?: string; benefits?: PartnerBenefit[] }
export interface AdminPartner extends Partner { active: boolean; archivedAt: string | null; updatedAt: string; merchant: { id: string; active: boolean; asaasSandboxWalletId: string | null; asaasProductionWalletId: string | null; offers: { id: string; cashbackBps: number; commissionBps: number; active: boolean; customerQrEnabled: boolean }[]; operators: { userId: string; active: boolean; user: Pick<Member, 'id' | 'name' | 'email' | 'active' | 'role'> }[] } | null }
export interface Ticket {
  id: string;
  serverTime?: string;
  status: 'PENDING' | 'ISSUED' | 'USED' | 'CANCELED' | 'EXPIRED';
  priceCents: number;
  quantity: number;
  expiresAt: string | null;
  createdAt: string;
  usedQuantity?: number;
  deletedAt?: string | null;
  voidedQuantity?: number;
  remainingQuantity?: number;
  entryQr?: string | null;
  payment?: { method: 'MANUAL' | 'FREE' | 'ASAAS' | 'SICREDI' | 'PAGBANK'; amountCents: number; refundedCents?: number; confirmedAt: string } | null;
  match: Match;
  sector: Sector;
}
export interface CardToken { token: string; expiresAt: string; serverTime?: string; issuedAt?: string }
export interface TicketQr { token: string; qr: string; code: string; ticketId: string; expiresAt: string; serverTime: string; remainingQuantity: number }
export interface TicketQuote {
  match: Match; sector: Sector; quantity: number; available: number;
  unitPriceCents: number; subtotalCents: number; discountPercent: number; discountCents: number; totalCents: number;
  serverTime: string; expiresAt: string; paymentInstructions: string;
}
export interface GateCredential { token?: string; code?: string }
export interface Employee { id: string; name: string; email: string; contact: string; updatedAt: string; role: Exclude<Member['role'], 'USER' | 'OWNER'>; active: boolean; assignmentsV1: { allocationId: string; sectorName: string; matchId: string; matchLabel: string; active: boolean }[]; assignments: { sectorId: string; allocationId?: string | null; sectorName: string; matchId: string; matchLabel: string; active: boolean }[] }
export interface TicketReview extends Ticket { holder: string; qrExpiresAt: string; serverTime: string; decision: 'REVIEW'; message: string }
export interface AdmissionResult { ticket: Ticket & { holder: string }; duplicate: boolean; decision: 'ALLOW' | 'ALREADY_RECORDED'; admission: { id: string; quantity: number; createdAt: string } }
export interface PointEntry { id: string; amount: number; reason: string; createdAt: string }
export interface Reward { id: string; title: string; description: string; cost: number; stock: number; icon: string }
export interface Redemption { id: string; rewardId: string; cost: number; createdAt: string; reward: Reward }
export interface Engagement { checkInPoints: number; checkInEnabled: boolean; checkedIn: boolean; day: string; earnedPoints?: number; ledger: PointEntry[]; rewards: Reward[]; redemptions: Redemption[]; ranking: { name: string; points: number; you: boolean }[] }
export interface Prediction { matchId: string; homeScore: number; awayScore: number }
export interface Dashboard { member: Member; nextMatch: Match | null; matches: Match[]; partners: Partner[]; tickets: Ticket[]; engagement: Engagement; predictions: Prediction[] }
export interface AdminOverview { users: number; matches: number; issuedTickets: number; pendingReservations: number; upcomingCounterMatches?: { id: string; timeMandante: string; timeVisitante: string; dataPartida: string; status: string }[] }
export interface AdminTicket extends Ticket { revision: string; user: { id: string; name: string; email: string } }
export interface ReportPagination { total: number; limit: number; offset: number; hasMore: boolean }
export interface SalesReport {
  items: AdminTicket[]; pagination: ReportPagination; serverTime: string;
  summary: { orders: number; soldQuantity: number; reservedQuantity: number; freeQuantity: number; confirmedRevenueCents: number; refundedRevenueCents: number; archivedRevenueCents: number; gatewayFeeCents:number; companyCents:number; clubCents:number };
  inventory: { capacity: number; occupied: number; available: number; sectors: (Sector & { occupied: number; soldQuantity: number; reservedQuantity: number; usedQuantity: number })[] };
}
export interface GateOperator { id: string; name: string; email: string; active: boolean }
export interface AdminAdmission {
  protocol: string; quantity: number; createdAt: string; actor: { id: string; name: string; email: string };
  ticket: { id: string; deletedAt: string | null; status: Ticket['status']; quantity: number; usedQuantity: number; user: { id: string; name: string; email: string }; match: Pick<Match, 'id' | 'homeTeam' | 'awayTeam' | 'startsAt' | 'stadium'>; sector: Pick<Sector, 'id' | 'name'> };
}
export interface GateDenial {
  protocol: string; createdAt: string; actor: { id: string; name: string; email: string }; reason: string; stage: 'INSPECT' | 'ADMIT' | null;
  match: Pick<Match, 'id' | 'homeTeam' | 'awayTeam' | 'startsAt'> | null; sector: Pick<Sector, 'id' | 'name'> | null;
}
export interface AdmissionHistory { items: AdminAdmission[]; pagination: ReportPagination; summary: { operations: number; admittedQuantity: number } }
export interface DenialHistory { items: GateDenial[]; pagination: ReportPagination }
export interface AdminSaleQuote {
  revision: string; sector: Sector; quantity: number; available: number; discountPercent: number;
  totalCents: number; unitPriceCents: number | null; priceLocked: boolean; serverTime: string; expiresAt: string;
}
export interface ClubPlan { active?: boolean; description?: string; durationDays?: number; id: string; name: string; priceCents: number; discountPercent: number }
export interface AuditEvent { id: string; action: string; entityId: string; createdAt: string; actor: { name: string }; details: Record<string, unknown> }
export interface CashCharge {
  paymentIntentId?: string | null;
  id: string; tenant: { slug: string; name: string }; merchant: { name: string };
  channel: 'CASHIER_QR' | 'CUSTOMER_QR'; status: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELED' | 'EXPIRED';
  amountCents: number; cashbackCents: number; merchantCents: number; commissionCents: number; gatewayFeeCents: number;
  customerLinked: boolean; demo: boolean; pixPayload: string | null; saleCode: string; saleQr: string;
  expiresAt: string; createdAt: string; paidAt: string | null;
}
export interface PixIntent {
  provider?: 'asaas' | 'sicredi' | 'pagbank';
  shopOrderId?: string | null;
  counterOrderId?: string | null; membershipOrderId?: string | null;
  id: string; ticketId: string | null; chargeId: string | null; environment: 'sandbox' | 'production';
  state: 'QUEUED' | 'CREATING' | 'PENDING' | 'PROCESSING' | 'RECEIVED' | 'REFUNDING' | 'REFUNDED' | 'CANCELED' | 'REVIEW' | 'PARTIAL_REFUND';
  amountCents: number; refundedCents: number; pixPayload: string | null; expiresAt: string; failureCode: string | null; serverTime: string;
}
export interface BillingProfile { enabled: boolean; environment: 'sandbox' | 'production'; configured: boolean; documentLast4: string | null }
export interface AdminPixIntent extends PixIntent { providerReference: string | null; attempts: number; updatedAt: string }
export interface CashWallet {
  tenant: { slug: string; name: string }; customerCode: string; availableCents: number; debtCents: number; demo: boolean;
  entries: { id: string; kind: 'CASHBACK' | 'REVERSAL'; amountCents: number; balanceAfterCents: number; merchant: string; createdAt: string }[];
  charges: CashCharge[];
}
export interface MerchantSetup {
  demo: boolean; enabled: boolean;
  merchants: { id: string; name: string; fixedQr: string; offers: { id: string; tenant: { slug: string; name: string }; cashbackBps: number; commissionBps: number; customerQrEnabled: boolean }[] }[];
}
