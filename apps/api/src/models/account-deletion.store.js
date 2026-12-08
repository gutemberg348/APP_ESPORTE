import { randomUUID } from 'node:crypto';
import { serializable } from '../lib/business-rules.js';
import { AppError } from '../lib/errors.js';
import { shopContactRemoved } from '../lib/shop-inventory.js';

const IN_PROGRESS_DELIVERY = ['PAID', 'PREPARING', 'READY', 'SHIPPED', 'REFUND_REVIEW'];
const RECENT_LOGIN_MS = 15 * 60_000;

export function deleteSupporterAccount(client, { userId, sessionId }, now = new Date()) {
  return serializable(client, async tx => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (user?.accountDeletedAt) return;
    if (!user?.active || user.role !== 'USER') {
      throw new AppError(403, 'SUPPORTER_ACCOUNT_REQUIRED', 'A exclusão pelo app é para contas de torcedor.');
    }
    const session = sessionId && await tx.session.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now }, createdAt: { gte: new Date(now.getTime() - RECENT_LOGIN_MS) } },
      select: { id: true },
    });
    if (!session) throw new AppError(409, 'ACCOUNT_DELETE_REAUTH', 'Entre novamente para confirmar que você é o titular da conta.');

    // Keep the opaque ID for financial records. The previous login cannot be recovered.
    await tx.user.update({ where: { id: userId }, data: {
      accountDeletedAt: now, active: false, name: 'Conta excluída', email: `${randomUUID()}@deleted.invalid`,
      passwordHash: '', avatar: null, points: 0, city: '', contact: '', preferences: {},
      schoolInterested: false, referralCode: randomUUID(), referredById: null,
    } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    const appleIdentities = await tx.socialIdentity.findMany({
      where: { userId, provider: 'apple', appleRefreshTokenEncrypted: { not: null } },
      select: { id: true, appleRefreshTokenEncrypted: true },
    });
    if (appleIdentities.length) await tx.appleTokenRevocation.createMany({
      data: appleIdentities.map(identity => ({ id: identity.id, payload: identity.appleRefreshTokenEncrypted })),
    });
    await tx.socialIdentity.deleteMany({ where: { userId } });
    await tx.socialAuthAttempt.deleteMany({ where: { profile: { path: ['email'], equals: user.email } } });
    await tx.user.updateMany({ where: { referredById: userId }, data: { referredById: null } });
    await tx.referral.deleteMany({ where: { userId } });
    await tx.prediction.deleteMany({ where: { userId } });
    await tx.pointEntry.deleteMany({ where: { userId } });
    await tx.redemption.deleteMany({ where: { userId } });
    await tx.membership.deleteMany({ where: { userId } });
    await tx.shopShippingQuote.deleteMany({ where: { userId } });

    await tx.ticketAccessCode.deleteMany({ where: { ticket: { userId } } });
    await tx.ticket.updateMany({ where: { userId }, data: {
      entryToken: null, entryVersion: { increment: 1 }, purchaseDocumentId: null,
    } });
    await tx.purchaseDocument.deleteMany({ where: { userId } });
    await tx.billingCustomer.updateMany({ where: { userId }, data: { documentEncrypted: '', documentLast4: '' } });

    // Close unpaid orders and wake the existing payment reconciliation worker.
    await tx.ticket.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'CANCELED', expiresAt: null } });
    await tx.membershipOrder.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    await tx.shopOrder.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'CANCELED', version: { increment: 1 } } });
    await tx.gatewayIntent.updateMany({
      where: { state: { in: ['QUEUED', 'CREATING', 'PENDING'] }, cancelRequestedAt: null, OR: [
        { ticket: { userId, status: 'CANCELED', payment: null } },
        { membershipOrder: { userId, status: 'EXPIRED' } },
        { shopOrder: { userId, status: 'CANCELED', payment: null } },
      ] },
      data: { cancelRequestedAt: now, pixPayload: null, pixImage: null, nextAttemptAt: now, wakeVersion: { increment: 1 } },
    });
    await tx.shopOrder.updateMany({ where: { userId, status: { notIn: IN_PROGRESS_DELIVERY } }, data: shopContactRemoved });

    await tx.auditLog.create({ data: { actorId: userId, action: 'SUPPORTER_ACCOUNT_DELETED', entityId: userId, details: {} } });
  });
}
