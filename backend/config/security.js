/**
 * SmartCard BUS - Configurações Centralizadas de Segurança (AppSec / OWASP)
 * Gestão de segredos via ambiente com fallback seguro para Vercel, CORS restritivo e cabeçalhos HTTP seguros.
 */

const crypto = require('crypto');
const { loadEnv } = require('./env');

loadEnv();

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';

// Fallback determinístico por ambiente caso JWT_SECRET ainda não esteja configurado no painel da Vercel
const FALLBACK_BASE = process.env.MYSQL_PASSWORD
  ? crypto
      .createHmac('sha256', 'smartcard_bus_vercel_fallback_2026')
      .update(String(process.env.MYSQL_PASSWORD))
      .digest('hex')
  : 'smartcard_bus_bank_grade_hmac_secret_2026';

let warnedPlaceholderSecret = false;

function getJwtSecret() {
  const envSecret = String(process.env.JWT_SECRET || '').trim();
  const isPlaceholder =
    !envSecret ||
    envSecret.includes('SUBSTITUA') ||
    envSecret.includes('CHANGE_ME') ||
    envSecret.length < 16;

  if (isPlaceholder) {
    if (IS_PRODUCTION && !warnedPlaceholderSecret) {
      warnedPlaceholderSecret = true;
      console.warn(
        '[AppSec Warning] JWT_SECRET ausente ou padrão em produção. Cadastre uma chave forte no painel da Vercel.'
      );
    }
    return FALLBACK_BASE;
  }

  return envSecret;
}

function getAllowedOrigins() {
  const defaults = [
    'http://localhost:8081',
    'http://127.0.0.1:8081',
    'http://localhost:19006',
    'http://127.0.0.1:19006',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
  ];

  const configured = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (process.env.VERCEL_URL) {
    configured.push(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    configured.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  if (process.env.EXPO_PUBLIC_APP_URL) {
    configured.push(process.env.EXPO_PUBLIC_APP_URL.trim());
  }

  return Array.from(new Set([...defaults, ...configured]));
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-XSS-Protection': '0',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

const VALID_ROLES = ['commuter', 'student', 'senior', 'corporate', 'operator', 'admin'];

const ROLE_PERMISSIONS = {
  commuter: ['cards:read', 'cards:recharge', 'cards:transfer', 'profile:self'],
  student: ['cards:read', 'cards:recharge', 'cards:transfer', 'cards:student_proof', 'profile:self'],
  senior: ['cards:read', 'cards:recharge', 'profile:self'],
  corporate: ['cards:read', 'cards:recharge', 'cards:transfer', 'profile:self'],
  operator: ['cards:read', 'admin:users:read', 'profile:self'],
  admin: [
    'cards:read',
    'cards:recharge',
    'cards:transfer',
    'admin:users:read',
    'admin:users:write',
    'admin:metrics:read',
    'profile:self',
  ],
};

const RATE_LIMIT_CONFIG = {
  authWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 60 * 1000),
  authMaxRequests: Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
  apiWindowMs: Number(process.env.API_RATE_LIMIT_WINDOW_MS || 60 * 1000),
  apiMaxRequests: Number(process.env.API_RATE_LIMIT_MAX || 180),
};

module.exports = {
  NODE_ENV,
  IS_PRODUCTION,
  getJwtSecret,
  getAllowedOrigins,
  SECURITY_HEADERS,
  VALID_ROLES,
  ROLE_PERMISSIONS,
  RATE_LIMIT_CONFIG,
};

