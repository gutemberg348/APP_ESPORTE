import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../lib/errors.js';
import { createJsonCipher } from '../lib/json-cipher.js';

export const bankPixMode = settings => ['sicredi', 'pagbank'].includes(settings.PAYMENT_MODE);
export const bankPixEnvironment = (settings, provider = settings.PAYMENT_MODE) => provider === 'pagbank' ? settings.PAGBANK_ENV : settings.SICREDI_PIX_ENV;
export const activePixIntent = (settings, intent) => bankPixMode(settings) && intent.provider === settings.PAYMENT_MODE && intent.environment === bankPixEnvironment(settings);

export async function pixConfigured(db, settings, slug = settings.TENANT_SLUG) {
  if (settings.PAYMENT_MODE === 'sicredi') return true;
  if (settings.PAYMENT_MODE !== 'pagbank' || !settings.PAGBANK_DATA_SECRET) return false;
  return Boolean((await db.pagBankSetting.findUnique({ where: { tenantSlug_environment: { tenantSlug: slug, environment: settings.PAGBANK_ENV } }, select: { activeAccountId: true } }))?.activeAccountId);
}

export async function bankIntentFields(tx, settings, userId, { slug = settings.TENANT_SLUG, buyer } = {}) {
  if (!bankPixMode(settings)) throw new AppError(503, 'PIX_DISABLED', 'O pagamento Pix não está habilitado.');
  const suffix = randomUUID().replaceAll('-', '');
  if (settings.PAYMENT_MODE === 'sicredi') return {
    provider: 'sicredi', environment: settings.SICREDI_PIX_ENV, providerReference: settings.SICREDI_PIX_TXID_PREFIX + suffix,
    snapshot: { userId, receivingKeyHash: createHash('sha256').update(settings.SICREDI_PIX_RECEIVING_KEY).digest('hex') },
  };
  const environment = settings.PAGBANK_ENV;
  const config = await tx.pagBankSetting.findUnique({ where: { tenantSlug_environment: { tenantSlug: slug, environment } }, select: { activeAccountId: true } });
  if (!config?.activeAccountId || !settings.PAGBANK_DATA_SECRET) throw new AppError(503, 'PAGBANK_ACCOUNT_REQUIRED', 'O clube ainda precisa configurar a conta PagBank para receber Pix.');
  let customer = buyer;
  if (!customer) {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true, email: true, active: true, purchaseDocument: { select: { cpf: true } } } });
    if (!user?.active || !user.purchaseDocument) throw new AppError(422, 'PURCHASE_CPF_REQUIRED', 'Informe seu CPF no app para continuar a compra.');
    customer = { name: user.name, email: user.email, tax_id: user.purchaseDocument.cpf };
  }
  return { provider: 'pagbank', environment, providerReference: 'PGB' + suffix, pagBankAccountId: config.activeAccountId,
    snapshot: { userId, customerEncrypted: createJsonCipher(settings.PAGBANK_DATA_SECRET).encrypt(customer) } };
}
