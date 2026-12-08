import { createPrivateKey } from 'node:crypto';
import { decodeJwt, SignJWT } from 'jose';
import { createJsonCipher } from './json-cipher.js';

const issuer = 'https://appleid.apple.com';

export function createAppleSignIn(config, fetcher = fetch) {
  const clientId = config.APPLE_SERVICE_ID;
  const secret = config.APPLE_REFRESH_TOKEN_SECRET;
  const team = config.APPLE_SIGN_IN_TEAM_ID;
  const keyId = config.APPLE_SIGN_IN_KEY_ID;
  const cipher = /^[a-f0-9]{64}$/i.test(secret || '') ? createJsonCipher(secret) : null;
  let key;
  let existing;
  try {
    if (config.APPLE_SIGN_IN_PRIVATE_KEY_BASE64 && /^[A-Z0-9]{10}$/.test(team) && /^[A-Z0-9]{10}$/.test(keyId)) {
      const parsed = createPrivateKey(Buffer.from(config.APPLE_SIGN_IN_PRIVATE_KEY_BASE64, 'base64'));
      if (parsed.asymmetricKeyType === 'ec' && parsed.asymmetricKeyDetails.namedCurve === 'prime256v1') key = parsed;
    } else if (config.APPLE_CLIENT_SECRET) {
      const claims = decodeJwt(config.APPLE_CLIENT_SECRET);
      if (claims.sub === clientId && claims.aud === issuer) existing = claims;
    }
  } catch { /* Incomplete credentials keep the provider disabled. */ }
  const available = () => Boolean(clientId && cipher && (key || existing?.exp > Math.floor(Date.now() / 1000) + 30));
  async function getClientSecret() {
    if (!available()) throw new Error('Apple credentials unavailable');
    if (!key) return config.APPLE_CLIENT_SECRET;
    return new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: keyId })
      .setIssuer(team).setSubject(clientId).setAudience(issuer)
      .setIssuedAt().setExpirationTime('1h').sign(key);
  }
  return {
    clientId, available, getClientSecret,
    sealRefreshToken: refreshToken => cipher.encrypt({ clientId, refreshToken }),
    async revoke(payload) {
      const data = cipher.decrypt(payload);
      if (data.clientId !== clientId) throw new Error('Apple Services ID changed');
      const response = await fetcher(`${issuer}/auth/revoke`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId, client_secret: await getClientSecret(),
          token: data.refreshToken, token_type_hint: 'refresh_token',
        }),
      });
      if (!response.ok) throw new Error('Apple token revocation failed');
    },
  };
}

export async function processAppleRevocation(client, apple, now = () => new Date()) {
  if (!apple.available()) return false;
  const due = await client.appleTokenRevocation.findFirst({
    where: { nextAttemptAt: { lte: now() } }, orderBy: { nextAttemptAt: 'asc' },
  });
  if (!due) return false;
  const lease = new Date(now().getTime() + 60_000);
  const claim = { id: due.id, nextAttemptAt: due.nextAttemptAt };
  const changed = await client.appleTokenRevocation.updateMany({ where: claim, data: { nextAttemptAt: lease } });
  if (!changed.count) return false;
  const leased = { id: due.id, nextAttemptAt: lease };
  try {
    await apple.revoke(due.payload);
    await client.appleTokenRevocation.deleteMany({ where: leased });
  } catch {
    const delay = Math.min(24 * 60, 2 ** Math.min(due.attempts, 11)) * 60_000;
    await client.appleTokenRevocation.updateMany({
      where: leased, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now().getTime() + delay) },
    });
  }
  return true;
}
