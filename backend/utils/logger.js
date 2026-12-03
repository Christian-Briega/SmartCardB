/**
 * SmartCard BUS - Logger Estruturado (Pino)
 * Registra eventos de auditoria, erros e métricas HTTP mascarando dados sensíveis (LGPD/OWASP).
 */

const pino = require('pino');

const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);

const logger = pino({
  name: 'smartcard-bus-api',
  level: process.env.LOG_LEVEL || (isTestEnv ? 'silent' : 'info'),
  redact: {
    paths: [
      'password',
      'newPassword',
      'password_hash',
      'token',
      'accessToken',
      'brevoApiKey',
      'req.headers.authorization',
      'req.headers.cookie',
      '*.password',
      '*.password_hash',
      '*.token',
      '*.accessToken',
    ],
    censor: '[REDACTED]',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

module.exports = { logger };

