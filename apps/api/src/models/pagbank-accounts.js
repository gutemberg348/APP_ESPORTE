import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../lib/errors.js';
import { serializable } from '../lib/business-rules.js';
import { createJsonCipher } from '../lib/json-cipher.js';
import { isAdminRole, assertAdminRole } from '../lib/admin-roles.js';
import { createPagBankClient } from '../payments/pagbank/client.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (code, message, status = 409) => new AppError(status, code, message);
const changed = () => fail('PAGBANK_SETTINGS_CHANGED', 'A configuração do PagBank mudou. Atualize a tela e tente novamente.');
const fromToken = result => ({ accessToken: result.access_token, refreshToken: result.refresh_token });
const renewalAt = (now, seconds) => new Date(now.getTime() + Math.max(1, seconds - 60) * 1000);

export function createPagBankAccounts(db, settings, { api = createPagBankClient(settings.PAGBANK_ENV), now = () => new Date() } = {}) {
  const scope = { tenantSlug: settings.TENANT_SLUG, environment: settings.PAGBANK_ENV };
  const where = { tenantSlug_environment: scope };
  const redirectUri = new URL('/v1/payments/pagbank/connect/callback', settings.PAGBANK_PUBLIC_API_ORIGIN).href;
  const cipher = settings.PAGBANK_DATA_SECRET && createJsonCipher(settings.PAGBANK_DATA_SECRET);
  const audit = (tx, actorId, action, details = {}) => tx.auditLog.create({ data: { actorId, action, entityId: scope.tenantSlug, details: { environment: scope.environment, ...details } } });

  function requireKey() {
    if (!cipher) throw fail('PAGBANK_SETUP_REQUIRED', 'Configure PAGBANK_DATA_SECRET no servidor para salvar as credenciais.', 503);
  }
  function application(setting) {
    const { clientSecret = '', applicationToken = '' } = setting?.applicationEncrypted ? cipher.decrypt(setting.applicationEncrypted) : {};
    return { clientId: setting?.clientId || '', clientSecret, applicationToken };
  }
  async function status() {
    const setting = await db.pagBankSetting.findUnique({ where, include: { activeAccount: { select: { method: true, sellerId: true } } } });
    const app = cipher ? application(setting) : {};
    return { enabled: settings.PAYMENT_MODE === 'pagbank', environment: scope.environment, storageReady: Boolean(cipher),
      version: setting?.version || 0, clientId: setting?.clientId || '', hasClientSecret: Boolean(app.clientSecret),
      hasApplicationToken: Boolean(app.applicationToken), method: setting?.activeAccount?.method || null,
      sellerId: setting?.activeAccount?.sellerId || null, redirectUri };
  }
  async function install(tx, actorId, version, data, account) {
    const current = await tx.pagBankSetting.findUnique({ where });
    if (version !== (current?.version || 0)) throw changed();
    const saved = account && await tx.pagBankAccount.create({ data: { ...scope, ...account } });
    const values = { ...data, ...(saved && { activeAccountId: saved.id }) };
    if (current) {
      const result = await tx.pagBankSetting.updateMany({ where: { ...scope, version }, data: { ...values, version: { increment: 1 } } });
      if (result.count !== 1) throw changed();
    } else await tx.pagBankSetting.create({ data: { ...scope, ...values } });
    await audit(tx, actorId, 'PAGBANK_SETTINGS_UPDATED', { ...(saved && { accountMethod: saved.method }) });
  }
  return {
    status,
    async save(actorId, input) {
      requireKey();
      const setting = await db.pagBankSetting.findUnique({ where });
      if (input.version !== (setting?.version || 0)) throw changed();
      const app = application(setting);
      const clientId = input.clientId ?? app.clientId;
      const clientSecret = input.clientSecret ?? app.clientSecret;
      const applicationToken = input.applicationToken ?? app.applicationToken;
      if (clientId !== app.clientId && !input.clientSecret && clientId) throw fail('PAGBANK_SECRET_REQUIRED', 'Informe o Client Secret correspondente ao novo Client ID.');
      if (input.sellerToken) await api.webhookPublicKey(input.sellerToken);
      const account = input.sellerToken ? { method: 'token', credentialsEncrypted: cipher.encrypt({ accessToken: input.sellerToken }) } : null;
      await serializable(db, tx => install(tx, actorId, input.version, {
        clientId: clientId || null, applicationEncrypted: cipher.encrypt({ clientSecret, applicationToken }),
      }, account));
      return status();
    },
    async reveal(user) {
      assertAdminRole(user, 'OWNER');
      requireKey();
      const app = application(await db.pagBankSetting.findUnique({ where }));
      await audit(db, user.id, 'PAGBANK_CLIENT_SECRET_VIEWED');
      return { clientId: app.clientId, clientSecret: app.clientSecret };
    },
    async start(actorId) {
      requireKey();
      const setting = await db.pagBankSetting.findUnique({ where });
      const app = application(setting);
      if (!app.clientId || !app.clientSecret || !app.applicationToken) throw fail('PAGBANK_CONNECT_UNCONFIGURED', 'Salve o Client ID, Client Secret e token da aplicação para usar o Connect.');
      const state = randomBytes(32).toString('hex'), expiresAt = new Date(now().getTime() + 10 * 60000);
      await db.pagBankAuthorization.deleteMany({ where: { ...scope, expiresAt: { lte: now() } } });
      await db.pagBankAuthorization.create({ data: { ...scope, stateHash: hash(state), actorId, settingsVersion: setting.version, expiresAt } });
      return { authorizationUrl: api.authorizeUrl(app.clientId, redirectUri, state) };
    },
    async complete(state, code) {
      requireKey();
      const attempt = await serializable(db, async tx => {
        const attempt = await tx.pagBankAuthorization.findUnique({ where: { stateHash: hash(state) } });
        if (!attempt || attempt.tenantSlug !== scope.tenantSlug || attempt.environment !== scope.environment || attempt.expiresAt <= now()) throw fail('PAGBANK_STATE_INVALID', 'A autorização expirou. Inicie outra no painel.');
        await tx.pagBankAuthorization.delete({ where: { stateHash: attempt.stateHash } });
        return attempt;
      });
      const actor = await db.user.findUnique({ where: { id: attempt.actorId }, select: { active: true, role: true } });
      if (!actor?.active || !isAdminRole(actor.role)) throw fail('PAGBANK_ADMIN_REQUIRED', 'A conta que iniciou a autorização não pode mais gerenciar a integração.', 403);
      const setting = await db.pagBankSetting.findUnique({ where });
      if (setting?.version !== attempt.settingsVersion) throw changed();
      const app = application(setting);
      const result = await api.exchange(app, code, redirectUri);
      if (result.scope) {
        const grants = new Set(result.scope.split(/[\s+,]+/));
        if (!grants.has('payments.create') || !grants.has('payments.refund')) throw fail('PAGBANK_SCOPE_INCOMPLETE', 'Autorize pagamentos e reembolsos no PagBank.');
      }
      await serializable(db, tx => install(tx, attempt.actorId, attempt.settingsVersion, {}, {
        method: 'connect', sellerId: result.account_id ?? null,
        credentialsEncrypted: cipher.encrypt({ ...fromToken(result), app }), refreshAt: renewalAt(now(), result.expires_in),
      }));
    },
    async credentials(id) {
      requireKey();
      const account = await db.pagBankAccount.findFirst({ where: { id, ...scope } });
      if (!account) throw fail('PAGBANK_ACCOUNT_NOT_FOUND', 'A conta PagBank desta cobrança não está disponível.');
      const current = cipher.decrypt(account.credentialsEncrypted);
      if (account.method === 'token' || account.refreshAt > now()) return current;
      const refreshLeaseToken = randomUUID();
      const claimed = await db.pagBankAccount.updateMany({ where: { id, refreshAt: { lte: now() },
        OR: [{ refreshLeaseUntil: null }, { refreshLeaseUntil: { lte: now() } }] },
        data: { refreshLeaseToken, refreshLeaseUntil: new Date(now().getTime() + 60000) },
      });
      if (!claimed.count) throw fail('PAGBANK_REFRESH_IN_PROGRESS', 'A renovação do acesso PagBank está em andamento.', 503);
      try {
        const result = await api.refresh(current.app, current.refreshToken);
        if (account.sellerId && result.account_id && result.account_id !== account.sellerId) throw fail('PAGBANK_ACCOUNT_CHANGED', 'A renovação retornou outra conta PagBank.');
        const next = { ...fromToken(result), app: current.app, previousAccessToken: current.accessToken };
        const saved = await db.pagBankAccount.updateMany({ where: { id, refreshLeaseToken }, data: { credentialsEncrypted: cipher.encrypt(next), refreshAt: renewalAt(now(), result.expires_in) } });
        if (!saved.count) throw fail('PAGBANK_REFRESH_IN_PROGRESS', 'A renovação precisa ser retomada.', 503);
        return next;
      } finally {
        await db.pagBankAccount.updateMany({ where: { id, refreshLeaseToken }, data: { refreshLeaseToken: null, refreshLeaseUntil: null } });
      }
    },
  };
}
