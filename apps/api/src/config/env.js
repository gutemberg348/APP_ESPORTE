import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  TRUST_PROXY: z.union([z.enum(['false', 'loopback']), z.ipv4(), z.ipv6()]).default('false'),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  CORS_ORIGINS: z.string().default('http://localhost:8081,http://localhost:8082'),
  CARD_TOKEN_SECRET: z.string().min(32),
  JWT_SECRET: z.string().min(64).max(512),
  JWT_ISSUER: z.string().min(3).max(200).default('nacional-api'),
  JWT_AUDIENCE: z.string().min(3).max(200).default('nacional-app'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(900),
  TICKET_QR_SECRET: z.string().min(64).max(512),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  SOCIAL_PUBLIC_API_URL: z.union([z.literal(''), z.url().refine(value => { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/'; }, 'Use a origem HTTPS pública da API, sem /v1.')]).default(''),
  SOCIAL_WEB_ORIGIN: z.union([z.literal(''), z.url().refine(value => { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/'; }, 'Use a origem HTTPS do app web, sem caminho.')]).default(''),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  APPLE_SERVICE_ID: z.string().default(''),
  APPLE_CLIENT_SECRET: z.string().default(''),
  APPLE_SIGN_IN_TEAM_ID: z.string().default(''),
  APPLE_SIGN_IN_KEY_ID: z.string().default(''),
  APPLE_SIGN_IN_PRIVATE_KEY_BASE64: z.string().default(''),
  APPLE_REFRESH_TOKEN_SECRET: z.string().default(''),
  PAYMENT_MODE: z.enum(['disabled', 'demo', 'sicredi', 'pagbank']).default('disabled'),
  PAGBANK_TERMINAL_TOKEN: z.union([z.literal(''), z.string().regex(/^[A-Za-z0-9_-]{32,128}$/)]).default(''),
  PAGBANK_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  PAGBANK_DATA_SECRET: z.union([z.literal(''), z.string().regex(/^[a-fA-F0-9]{64}$/)]).default(''),
  PAGBANK_PUBLIC_API_ORIGIN: z.string().default('https://api.esportedepatos.com.br'),
  SICREDI_PIX_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  SICREDI_PIX_API_URL: z.string().default(''),
  SICREDI_PIX_AUTH_URL: z.string().default(''),
  SICREDI_PIX_CLIENT_ID: z.string().default(''),
  SICREDI_PIX_CLIENT_SECRET: z.string().default(''),
  SICREDI_PIX_RECEIVING_KEY: z.string().max(140).default(''),
  SICREDI_PIX_CERT_PATH: z.string().default(''),
  SICREDI_PIX_KEY_PATH: z.string().default(''),
  SICREDI_PIX_CHAIN_PATH: z.string().default(''),
  SICREDI_PIX_CERT_PASSPHRASE: z.string().default(''),
  SICREDI_PIX_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(10000),
  SICREDI_PIX_TXID_PREFIX: z.string().regex(/^[A-Za-z0-9]{1,3}$/).default('ESP'),
  SICREDI_PIX_WEBHOOK_TOKEN: z.string().default(''),
  SICREDI_PIX_WEBHOOK_URL: z.string().default(''),
  PAYMENT_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(3000),
  MELHOR_ENVIO_ENVIRONMENT: z.enum(['sandbox', 'production']).default('sandbox'),
  MELHOR_ENVIO_TOKEN: z.string().max(6000).default(''),
  MELHOR_ENVIO_CONTACT_EMAIL: z.union([z.literal(''), z.email()]).default(''),
  MELHOR_ENVIO_SERVICES: z.string().regex(/^(\d+(,\d+)*)?$/).max(100).default('1,2'),
  TENANT_SLUG: z.string().regex(/^[a-z0-9-]{2,60}$/).default('nacional-patos'),
  OPENAI_API_KEY: z.string().trim().default(''),
  OPENAI_ASSISTANT_MODEL: z.string().trim().min(1).default('gpt-6-luna'),
  OPENAI_ASSISTANT_IMAGE_MODEL: z.string().trim().min(1).default('gpt-image-2.5-flare'),
  SMTP_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM_EMAIL: z.union([z.literal(''), z.email()]).default(''),
  SMTP_FROM_NAME: z.string().max(100).default('Sócio Esporte'),
  MAIL_DATA_SECRET: z.string().default(''),
  PASSWORD_RESET_PUBLIC_URL: z.url().default('http://localhost:8081/reset-password'),
  PRIVACY_CONTACT_EMAIL: z.email().default('comercial@topnetpb.com.br'),
  INVITATION_PUBLIC_URL: z.url().refine(value => { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash && u.pathname === '/app'; }, 'Use a URL pública do aplicativo terminada em /app.').default('http://localhost:8081/app'),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(30).default(15),
  MAIL_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(3000),
  TICKET_PAYMENT_INSTRUCTIONS: z.string().min(10).max(1000).default('Após reservar, apresente o número da reserva no atendimento do clube. O ingresso é emitido quando o administrador confirmar o pagamento recebido.'),
});
export function parseEnv(input) {
  const result = schema.parse(input);
  const resetUrl = new URL(result.PASSWORD_RESET_PUBLIC_URL);
  if (!['http:', 'https:'].includes(resetUrl.protocol) || resetUrl.username || resetUrl.password || resetUrl.search || resetUrl.hash) throw new Error('PASSWORD_RESET_PUBLIC_URL deve ser uma URL web sem credenciais, query ou fragmento.');
  if (result.NODE_ENV === 'production' && result.SMTP_ENABLED && resetUrl.protocol !== 'https:') throw new Error('Recuperação de senha exige HTTPS em produção.');
  if (result.SMTP_ENABLED && (!result.SMTP_HOST || !result.SMTP_USER || !result.SMTP_PASSWORD || !result.SMTP_FROM_EMAIL || result.MAIL_DATA_SECRET.length < 64)) throw new Error('Configure SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM_EMAIL e MAIL_DATA_SECRET (64+ caracteres).');
  if (result.SMTP_ENABLED && [result.JWT_SECRET, result.CARD_TOKEN_SECRET, result.TICKET_QR_SECRET].includes(result.MAIL_DATA_SECRET)) throw new Error('MAIL_DATA_SECRET deve ser exclusivo dos emails.');
  if (result.JWT_SECRET === result.CARD_TOKEN_SECRET) throw new Error('JWT_SECRET deve ser diferente do segredo da carteirinha.');
  if ([result.JWT_SECRET, result.CARD_TOKEN_SECRET].includes(result.TICKET_QR_SECRET)) throw new Error('TICKET_QR_SECRET deve ser exclusivo dos ingressos.');
  if (/development|change.?me|replace|exemplo/i.test(result.JWT_SECRET)) throw new Error('Configure JWT_SECRET com um segredo aleatório; execute npm run setup para gerar um.');
  if (result.NODE_ENV === 'production' && result.PAYMENT_MODE === 'demo') {
    throw new Error('O simulador de pagamentos não pode ser habilitado em produção.');
  }
  if (result.PAYMENT_MODE === 'pagbank' && !result.PAGBANK_DATA_SECRET) throw new Error('Gere PAGBANK_DATA_SECRET com 32 bytes aleatórios em hexadecimal para ativar o PagBank.');
  if (result.PAGBANK_DATA_SECRET) {
    const origin = new URL(result.PAGBANK_PUBLIC_API_ORIGIN);
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('PAGBANK_PUBLIC_API_ORIGIN precisa ser a origem pública HTTPS da API.');
    if ([result.JWT_SECRET, result.CARD_TOKEN_SECRET, result.TICKET_QR_SECRET, result.MAIL_DATA_SECRET, result.PAGBANK_TERMINAL_TOKEN].includes(result.PAGBANK_DATA_SECRET)) throw new Error('PAGBANK_DATA_SECRET deve ser exclusivo do PagBank.');
  }
  const sicrediKeys = ['SICREDI_PIX_CLIENT_ID', 'SICREDI_PIX_CLIENT_SECRET', 'SICREDI_PIX_RECEIVING_KEY', 'SICREDI_PIX_CERT_PATH', 'SICREDI_PIX_KEY_PATH'];
  if (result.PAYMENT_MODE === 'sicredi' || (result.PAYMENT_MODE === 'pagbank' && result.SICREDI_PIX_WEBHOOK_TOKEN && sicrediKeys.every(name => result[name].trim()))) {
    for (const name of sicrediKeys) if (!result[name].trim()) throw new Error(`Configure ${name} para habilitar o Pix Sicredi.`);
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(result.SICREDI_PIX_WEBHOOK_TOKEN)) throw new Error('Configure SICREDI_PIX_WEBHOOK_TOKEN aleatório (32–128 caracteres alfanuméricos, _ ou -).');
    if ([result.JWT_SECRET, result.TICKET_QR_SECRET, result.CARD_TOKEN_SECRET, result.SICREDI_PIX_CLIENT_SECRET].includes(result.SICREDI_PIX_WEBHOOK_TOKEN)) throw new Error('O token do webhook Sicredi deve ser exclusivo.');
    if (result.SICREDI_PIX_ENV === 'production') {
      result.SICREDI_PIX_API_URL ||= 'https://api-pix.sicredi.com.br/api/v2';
      result.SICREDI_PIX_AUTH_URL ||= 'https://api-pix.sicredi.com.br/oauth/token';
    }
    for (const name of ['SICREDI_PIX_API_URL', 'SICREDI_PIX_AUTH_URL']) {
      let target; try { target = new URL(result[name]); } catch { throw new Error(`Configure ${name}; URLs de homologação devem ser fornecidas pelo Sicredi.`); }
      if (target.protocol !== 'https:' || target.username || target.password || target.hash || target.search) throw new Error(`${name} deve ser HTTPS, sem credenciais, query ou fragmento.`);
    }
  }
  if (result.NODE_ENV === 'production' && result.CARD_TOKEN_SECRET.includes('development')) {
    throw new Error('Configure um CARD_TOKEN_SECRET próprio em produção.');
  }
  return { ...result, corsOrigins: result.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) };
}
export const env = parseEnv(process.env);
