/**
 * SmartCard BUS - Middlewares de Segurança OWASP (CORS, Headers, XSS, CSRF, Rate Limit)
 */

const {
  IS_PRODUCTION,
  getAllowedOrigins,
  SECURITY_HEADERS,
  RATE_LIMIT_CONFIG,
} = require('../config/security');
const { verifyCsrfToken } = require('../utils/crypto');
const { ForbiddenError, RateLimitError } = require('../utils/errors');

const SENSITIVE_SKIP_SANITIZE_KEYS = new Set([
  'password',
  'newPassword',
  'avatarUri',
  'qrCodeBase64',
  'pixCopiaECola',
  'accessToken',
  'brevoApiKey',
  'value',
  'payload',
]);

/**
 * Verifica se a origem HTTP é autorizada pela lista branca de CORS.
 */
function isOriginAllowed(origin) {
  if (!origin) return true; // Clientes nativos (React Native, cURL, Postman, webhooks)
  const allowed = getAllowedOrigins();
  if (allowed.includes(origin)) return true;

  // Permite subdomínios *.vercel.app do projeto em ambiente de preview/produção
  if (/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(origin)) {
    return true;
  }

  // Em desenvolvimento local, permite origens de rede local Expo (localhost / LAN)
  if (
    !IS_PRODUCTION &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i.test(origin)
  ) {
    return true;
  }

  return false;
}

/**
 * Monta cabeçalhos CORS restritivos + cabeçalhos de segurança OWASP.
 */
function buildResponseHeaders(req, requestId, extraHeaders = {}) {
  const origin = req.headers?.origin;
  const headers = {
    ...SECURITY_HEADERS,
    'X-Request-Id': requestId,
    Vary: 'Origin',
    ...extraHeaders,
  };

  if (origin && isOriginAllowed(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      'Content-Type, Authorization, X-Security-Protocol, X-Request-Timestamp, X-Request-Signature, X-CSRF-Token';
  }

  return headers;
}

/**
 * Sanitiza recursivamente strings contra ataques XSS / Script Injection no servidor.
 */
function sanitizeString(value) {
  return value
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]*>?/gm, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .trim();
}

function sanitizePayload(data, depth = 0) {
  if (depth > 8 || data === null || data === undefined) return data;
  if (typeof data === 'string') return sanitizeString(data);
  if (Array.isArray(data)) return data.map((item) => sanitizePayload(item, depth + 1));

  if (typeof data === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(data)) {
      // Protege contra Prototype Pollution
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      if (SENSITIVE_SKIP_SANITIZE_KEYS.has(key) && typeof val === 'string') {
        clean[key] = val;
      } else {
        clean[key] = sanitizePayload(val, depth + 1);
      }
    }
    return clean;
  }

  return data;
}

/**
 * Proteção Anti-CSRF para requisições Browser state-changing (POST/PUT/PATCH/DELETE).
 */
function enforceOriginAndCsrf(req, pathname) {
  const origin = req.headers?.origin;
  if (origin && !isOriginAllowed(origin)) {
    throw new ForbiddenError(`Origem não autorizada pela política de CORS: ${origin}`);
  }

  const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  const csrfExemptPaths = new Set(['/api/mercadopago/webhook']);

  if (!mutatingMethods.has(req.method) || csrfExemptPaths.has(pathname)) {
    return;
  }

  if (origin) {
    const hasCustomHeader = Boolean(req.headers['x-security-protocol']);
    const hasAuthHeader = Boolean(req.headers['authorization']);
    const csrfHeader = req.headers['x-csrf-token'];
    const hasValidCsrfToken = Boolean(csrfHeader && verifyCsrfToken(String(csrfHeader)));

    if (!hasCustomHeader && !hasAuthHeader && !hasValidCsrfToken) {
      throw new ForbiddenError(
        'Requisição bloqueada pela proteção anti-CSRF. Envie X-CSRF-Token, Authorization ou X-Security-Protocol.'
      );
    }
  }
}

/**
 * Rate Limiter em memória por IP + bucket (previne força bruta e DoS).
 */
class ServerRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  getClientIp(req) {
    const forwarded = req.headers?.['x-forwarded-for'];
    if (forwarded) {
      return String(forwarded).split(',')[0].trim();
    }
    return req.socket?.remoteAddress || 'unknown';
  }

  check(req, scope = 'api', customLimits = null) {
    const windowMs =
      customLimits?.windowMs ??
      (scope === 'auth' ? RATE_LIMIT_CONFIG.authWindowMs : RATE_LIMIT_CONFIG.apiWindowMs);
    const max =
      customLimits?.max ??
      (scope === 'auth' ? RATE_LIMIT_CONFIG.authMaxRequests : RATE_LIMIT_CONFIG.apiMaxRequests);

    const ip = this.getClientIp(req);
    const key = `${scope}:${ip}`;
    const now = Date.now();
    const record = this.buckets.get(key);

    if (!record || now > record.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { remaining: max - 1, resetAt: now + windowMs };
    }

    record.count += 1;
    if (record.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      throw new RateLimitError(
        `Limite de requisições excedido (${max} req/${Math.round(windowMs / 1000)}s). Tente novamente em ${retryAfterSeconds}s.`,
        retryAfterSeconds
      );
    }

    return { remaining: Math.max(0, max - record.count), resetAt: record.resetAt };
  }

  reset() {
    this.buckets.clear();
  }
}

const rateLimiter = new ServerRateLimiter();

module.exports = {
  isOriginAllowed,
  buildResponseHeaders,
  sanitizeString,
  sanitizePayload,
  enforceOriginAndCsrf,
  ServerRateLimiter,
  rateLimiter,
};

