import { createRateLimiter } from '../rate-limit.js';
import { bearerToken } from '../authorization.js';
import { assertAdmin } from '../../lib/ticket-rules.js';
import { assertGateUser, assertGateRoute } from '../../lib/gate-rules.js';
import { AppError } from '../../lib/errors.js';
import { assertAdminRole } from '../../lib/admin-roles.js';

export function createAccessMiddleware(authenticate) {
  const limit = createRateLimiter();
  // Hundreds of phones on stadium Wi-Fi can share one public IP. The clock never queries the DB.
  const clockLimit = createRateLimiter({ max: 12000 });
  const authLimit = createRateLimiter({ max: 10, windowMs: 15 * 60000 });
  const refreshLimit = createRateLimiter({ max: 60, windowMs: 15 * 60000 });
  const gateLimit = createRateLimiter({ max: 90, windowMs: 60000 });
  const ticketLimits = {
    quote: createRateLimiter({ max: 30 }),
    checkout: createRateLimiter({ max: 10 }),
    qr: createRateLimiter({ max: 20 }),
  };
  const membershipLimits = { checkout: createRateLimiter({ max: 10 }), verify: createRateLimiter({ max: 90 }) };
  const shopLimits = { upload: createRateLimiter({ max: 20 }), quote: createRateLimiter({ max: 20 }), checkout: createRateLimiter({ max: 10 }) };
  function enforce(res, accepted, seconds, code, message) {
    if (accepted) return;
    res.set('Retry-After', String(seconds));
    throw new AppError(429, code, message);
  }
  return {
    general(req, res, next) {
      const budget = req.method === 'GET' && req.path === '/v1/stadium/clock' ? clockLimit : limit;
      enforce(res, budget(req.ip || req.socket.remoteAddress || 'unknown'), 60, 'RATE_LIMIT', 'Muitas requisições. Aguarde um minuto.');
      next();
    },
    route: (route) => async (req, res, next) => {
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      if (route.authLimit) enforce(res, authLimit(`${route.path}:${ip}`), 900, 'AUTH_RATE_LIMIT', 'Muitas tentativas. Aguarde 15 minutos.');
      if (route.refreshLimit) enforce(res, refreshLimit(ip), 900, 'REFRESH_RATE_LIMIT', 'Muitas renovações de sessão. Aguarde alguns minutos.');
      const auth = route.private || (route.optionalAuth && req.headers.authorization)
        ? await authenticate(bearerToken(req.headers.authorization)) : {};
      assertGateRoute(auth.user, route);
      if (route.admin) assertAdmin(auth.user);
      if (route.adminRole) assertAdminRole(auth.user, route.adminRole);
      if (route.ticketLimit) {
        const limiter = ticketLimits[route.ticketLimit];
        if (!limiter || !auth.user?.id) throw new Error('Limite de ingresso exige rota privada e escopo válido.');
        enforce(res, limiter(auth.user.id), 60, 'TICKET_RATE_LIMIT', 'Muitas tentativas com ingressos. Aguarde um minuto.');
      }
      if (route.membershipLimit) {
        const limiter = membershipLimits[route.membershipLimit];
        if (!limiter || !auth.user?.id) throw new Error('Limite de associação exige rota privada e escopo válido.');
        enforce(res, limiter(auth.user.id), 60, 'MEMBERSHIP_RATE_LIMIT', 'Muitas consultas de associação. Aguarde um minuto.');
      }
      if (route.shopLimit) {
        const limiter = shopLimits[route.shopLimit];
        if (!limiter || !auth.user?.id) throw new Error('Limite da loja exige rota privada e escopo válido.');
        enforce(res, limiter(auth.user.id), 60, 'SHOP_RATE_LIMIT', 'Muitas tentativas na loja. Aguarde um minuto.');
      }
      if (route.gate) {
        assertGateUser(auth.user);
        enforce(res, gateLimit(auth.user.id), 60, 'GATE_RATE_LIMIT', 'Muitas leituras. Aguarde um minuto.');
      }
      res.locals.auth = auth;
      next();
    },
  };
}
