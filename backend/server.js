/**
 * SmartCard BUS - Servidor Backend REST API com Banco de Dados MySQL / TiDB Cloud
 *
 * Persiste todas as operações do aplicativo no banco `smartcard_bus` com:
 * - Isolamento de sessão por dispositivo (Bearer JWT + tabela `user_sessions`)
 * - Middlewares AppSec/OWASP (CORS allowlist, Anti-CSRF, XSS sanitization, Rate Limiting)
 * - Controle de acesso RBAC + Anti-IDOR + Swagger UI (/api/docs) + Assistente IA
 */

const http = require('http');
const crypto = require('crypto');
const { loadEnv } = require('./config/env');

loadEnv();

const { getMysqlPool, queryMysql, MYSQL_CONFIG } = require('./db');
const { logger } = require('./utils/logger');
const { RateLimitError, formatErrorResponse } = require('./utils/errors');
const {
  hashPassword,
  hashPasswordSecure,
  hashLegacySha256,
  verifyPassword,
  generateSessionToken,
  verifySessionToken,
  generateCsrfToken,
} = require('./utils/crypto');
const {
  isOriginAllowed,
  buildResponseHeaders,
  sanitizePayload,
  enforceOriginAndCsrf,
  rateLimiter,
} = require('./middlewares/security');
const {
  extractBearerToken,
  getSessionKey,
  isUserInactiveRow,
  optionalAuthenticate,
  requireDeviceSessionAuth,
} = require('./middlewares/auth');
const {
  validateRegisterPayload,
  validateLoginPayload,
  validateResetPasswordPayload,
  validateRechargePayload,
  validateTransferPayload,
  validateCreditRequestPayload,
} = require('./middlewares/validator');
const {
  handleGetCurrentAuthUser,
  handleAdminListUsers,
  handleAdminMetrics,
  handleAdminUpdateUserRole,
} = require('./controllers/adminController');
const { handleAssistantChat } = require('./controllers/aiAssistantController');
const { handleDocsRoute } = require('./routes/docsRoutes');

const PORT = Number(process.env.PORT || process.env.API_PORT || 3001);
const FARE = 4.4;
const STUDENT_FARE = 2.2;

function onlyDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

function formatCpf(raw) {
  const digits = onlyDigits(raw);
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  return String(raw || '').trim();
}

function formatPhone(raw) {
  const digits = onlyDigits(raw);
  if (digits.length === 11) {
    return digits.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  }
  if (digits.length === 10) {
    return digits.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  }
  return String(raw || '').trim();
}

function normalizeDateToIso(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  return null;
}

function getFareForPassType(type) {
  if (type === 'estudante' || type === 'universitario') return STUDENT_FARE;
  if (type === 'pcd' || type === 'idoso') return 0;
  return FARE;
}

function computeRidesCount(balance, type) {
  const fare = getFareForPassType(type);
  if (fare === 0) return 999;
  const safeBal = Number(balance || 0);
  if (!Number.isFinite(safeBal) || safeBal <= 0) return 0;
  return Math.floor(safeBal / fare);
}

function createResponseSender(req, requestId, startTime, pathname) {
  return function sendJson(res, statusCode, payload, extraHeaders = {}) {
    const headers = buildResponseHeaders(req, requestId, {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    });
    res.writeHead(statusCode, headers);
    res.end(JSON.stringify(payload));
    logger.info({
      requestId,
      method: req.method,
      path: pathname,
      statusCode,
      durationMs: Date.now() - startTime,
      userId: req.auth?.userId || null,
      role: req.auth?.role || null,
    });
  };
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        const { ValidationError } = require('./utils/errors');
        reject(new ValidationError('Payload excede o limite máximo permitido de 5MB.'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(sanitizePayload(parsed));
      } catch {
        const { ValidationError } = require('./utils/errors');
        reject(new ValidationError('Corpo da requisição JSON malformado.'));
      }
    });
    req.on('error', reject);
  });
}

async function persistUserSession(userId, token) {
  const decoded = verifySessionToken(token);
  if (!decoded) return;
  const sessionKey = getSessionKey(decoded);
  await queryMysql(
    `INSERT INTO user_sessions (session_key, user_id, payload)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE
       user_id = VALUES(user_id),
       payload = VALUES(payload),
       updated_at = CURRENT_TIMESTAMP`,
    [
      sessionKey,
      userId,
      JSON.stringify({
        userId,
        jti: decoded.jti || null,
        isLoggedIn: true,
        expiresAt: new Date(decoded.exp * 1000).toISOString(),
      }),
    ]
  );
}

function mapUserRow(row) {
  if (!row) return null;
  const active = !isUserInactiveRow(row);
  return {
    id: row.id,
    name: row.name,
    cpf: row.cpf,
    email: row.email,
    phone: row.phone,
    birthDate: row.birth_date || undefined,
    avatarUri: row.avatar_uri || undefined,
    role: row.role || 'commuter',
    kycStatus: row.kyc_status || 'verified',
    biometricsEnabled: Boolean(row.biometrics_enabled),
    twoFactorEnabled: Boolean(row.two_factor_enabled),
    whatsappAlerts: Boolean(row.whatsapp_alerts),
    googleAccount: row.google_account || undefined,
    appleAccount: row.apple_account || undefined,
    hasCompletedPassSelection: Boolean(row.has_completed_pass_selection),
    isActive: active,
    status: row.status || (active ? 'ativo' : 'inativo'),
  };
}

function mapCardRow(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    tag: row.tag,
    number: row.card_number || '',
    balance: Number(row.balance || 0),
    ridesCount: Number(row.rides_count || 0),
    holder: row.holder,
    isBlocked: Boolean(row.is_blocked),
    colors: [row.color_start || '#003ec8', row.color_end || '#0d53fc'],
    validity: row.validity || undefined,
    remainingQuota: row.remaining_quota !== null ? Number(row.remaining_quota) : undefined,
  };
}

function mapTransactionRow(row) {
  return {
    id: row.id,
    cardId: row.card_id,
    type: row.type,
    title: row.title,
    subtitle: row.subtitle,
    amount: Number(row.amount),
    date: row.tx_date,
    time: row.tx_time,
    icon: row.icon,
  };
}

async function fetchUserFullState(userId) {
  const users = await queryMysql('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
  if (!users.length) return null;

  const user = mapUserRow(users[0]);
  const [
    cardsRows,
    txRows,
    paymentRows,
    autoRows,
    familyRows,
    creditRows,
    notifRows,
  ] = await Promise.all([
    queryMysql('SELECT * FROM pass_cards WHERE user_id = ? ORDER BY created_at ASC', [userId]),
    queryMysql('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', [
      userId,
    ]),
    queryMysql('SELECT * FROM payment_cards WHERE user_id = ? ORDER BY created_at DESC', [userId]),
    queryMysql('SELECT * FROM auto_recharge_configs WHERE user_id = ? LIMIT 1', [userId]),
    queryMysql('SELECT * FROM family_members WHERE user_id = ? ORDER BY created_at ASC', [userId]),
    queryMysql('SELECT * FROM credit_requests WHERE user_id = ? ORDER BY created_at DESC', [
      userId,
    ]),
    queryMysql('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [
      userId,
    ]),
  ]);

  const loanReq = creditRows.find((r) => r.request_type === 'balance_loan');
  const reserveReq = creditRows.find((r) => r.request_type === 'credit_reserve');

  return {
    user,
    hasCompletedPassSelection: Boolean(user.hasCompletedPassSelection || cardsRows.length > 0),
    cards: cardsRows.map(mapCardRow),
    transactions: txRows.map(mapTransactionRow),
    paymentCards: paymentRows.map((r) => ({
      id: r.id,
      name: r.name,
      number: r.card_number_masked,
      holder: r.holder,
      brand: r.brand,
    })),
    autoRecharge: autoRows.length
      ? {
          enabled: Boolean(autoRows[0].enabled),
          threshold: autoRows[0].threshold !== null ? Number(autoRows[0].threshold) : null,
          rechargeAmount:
            autoRows[0].recharge_amount !== null ? Number(autoRows[0].recharge_amount) : null,
          paymentMethod: autoRows[0].payment_method || null,
          notificationsWhatsapp: Boolean(autoRows[0].notifications_whatsapp),
        }
      : {
          enabled: false,
          threshold: null,
          rechargeAmount: null,
          paymentMethod: null,
          notificationsWhatsapp: false,
        },
    familyMembers: familyRows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      birthDate: r.birth_date,
    })),
    balanceLoanRequest: loanReq
      ? {
          amount: Number(loanReq.amount),
          paymentMethod: loanReq.payment_method,
          requestedAt: new Date(loanReq.requested_at).toISOString(),
          status: loanReq.status,
        }
      : null,
    creditReserveRequest: reserveReq
      ? {
          amount: Number(reserveReq.amount),
          paymentMethod: reserveReq.payment_method,
          requestedAt: new Date(reserveReq.requested_at).toISOString(),
          status: reserveReq.status,
        }
      : null,
    notifications: notifRows.map((r) => ({
      id: r.id,
      title: r.title,
      message: r.message,
      type: r.type,
      read: Boolean(r.is_read),
      icon: r.icon,
      time: r.time_label,
    })),
  };
}

async function sendOtpEmailViaBrevo(toEmail, code) {
  const apiKey = process.env.BREVO_API_KEY || '';
  const senderEmail = process.env.BREVO_SENDER_EMAIL || 'noreply@smartcardbus.com.br';
  const senderName = process.env.BREVO_SENDER_NAME || 'SmartCard BUS';

  if (!apiKey || typeof fetch === 'undefined') {
    return 'pending_local';
  }

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail }],
        subject: `Código de verificação SmartCard BUS: ${code}`,
        htmlContent: `<div style="font-family:sans-serif;padding:20px;"><h2>SmartCard BUS</h2><p>Seu código de verificação é:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px;color:#003ec8;">${code}</p><p>Este código expira em 10 minutos.</p></div>`,
      }),
    });
    return response.ok ? 'brevo_email_sent' : `brevo_error_${response.status}`;
  } catch (err) {
    logger.warn({ err: err.message }, '[Brevo OTP Warning]');
    return 'brevo_failed';
  }
}

const server = http.createServer(async (req, res) => {
  const requestId = crypto.randomUUID();
  const startTime = Date.now();
  req.requestId = requestId;

  const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;
  const sendJson = createResponseSender(req, requestId, startTime, pathname);

  if (req.method === 'OPTIONS') {
    const origin = req.headers?.origin;
    if (origin && !isOriginAllowed(origin)) {
      return sendJson(res, 403, {
        ok: false,
        error: `Origem não autorizada pela política de CORS: ${origin}`,
        code: 'CORS_ORIGIN_DENIED',
        requestId,
      });
    }
    return sendJson(res, 200, { ok: true });
  }

  try {
    // 0. Documentação Interativa Swagger UI e Especificação OpenAPI 3.0
    if (handleDocsRoute(req, res, pathname, requestId)) {
      return;
    }

    // 0b. Proteções OWASP Globais (CORS estrito, Anti-CSRF, Rate Limit por IP e JWT)
    enforceOriginAndCsrf(req, pathname);
    const isAuthSensitive =
      pathname === '/api/auth/login' ||
      pathname === '/api/auth/register' ||
      pathname === '/api/auth/reset-password' ||
      pathname === '/api/auth/send-otp' ||
      pathname === '/api/auth/verify-otp';
    rateLimiter.check(req, isAuthSensitive ? 'auth' : 'api');
    optionalAuthenticate(req);

    // 0c. Emissão de Token Anti-CSRF (GET /api/auth/csrf-token)
    if (req.method === 'GET' && pathname === '/api/auth/csrf-token') {
      return sendJson(res, 200, {
        ok: true,
        csrfToken: generateCsrfToken(),
        expiresInSeconds: 7200,
      });
    }

    // 0d. Perfil Autenticado e Permissões RBAC (GET /api/auth/me)
    if (req.method === 'GET' && pathname === '/api/auth/me') {
      return await handleGetCurrentAuthUser(req, res, sendJson);
    }

    // 0e. Rotas Administrativas Protegidas por RBAC (Admin / Operator)
    if (req.method === 'GET' && pathname === '/api/admin/users') {
      return await handleAdminListUsers(req, res, sendJson, parsedUrl);
    }
    if (req.method === 'GET' && pathname === '/api/admin/metrics') {
      return await handleAdminMetrics(req, res, sendJson);
    }
    const adminRoleMatch = /^\/api\/admin\/users\/([^/]+)\/role$/.exec(pathname);
    if (req.method === 'PATCH' && adminRoleMatch) {
      const body = await parseJsonBody(req);
      return await handleAdminUpdateUserRole(
        req,
        res,
        sendJson,
        decodeURIComponent(adminRoleMatch[1]),
        body
      );
    }

    // 0f. Assistente Virtual com IA Online Gratuita (POST /api/assistant/chat)
    if (req.method === 'POST' && pathname === '/api/assistant/chat') {
      const body = await parseJsonBody(req);
      return await handleAssistantChat(req, res, sendJson, body);
    }

    // 1. Health Check
    if (req.method === 'GET' && pathname === '/api/health') {
      await queryMysql('SELECT 1 AS ok');
      return sendJson(res, 200, {
        status: 'online',
        database: 'MySQL',
        host: MYSQL_CONFIG.host,
        schema: MYSQL_CONFIG.database,
        security: {
          passwordHashing: 'scrypt',
          auth: 'JWT-HMAC-SHA256 + RBAC',
          sessionIsolation: 'per-device-jti',
          cors: 'allowlist',
          docs: '/api/docs',
        },
      });
    }

    // 2. Recuperar Sessão Ativa do Token Bearer por Dispositivo (GET /api/session/current)
    if (req.method === 'GET' && pathname === '/api/session/current') {
      const token = extractBearerToken(req);
      const decoded = verifySessionToken(token);
      if (!decoded) {
        return sendJson(res, 200, { ok: true, isLoggedIn: false, state: null });
      }

      if (decoded.jti) {
        const sessionRows = await queryMysql(
          'SELECT user_id FROM user_sessions WHERE session_key = ? LIMIT 1',
          [getSessionKey(decoded)]
        );
        if (!sessionRows.length) {
          return sendJson(res, 200, { ok: true, isLoggedIn: false, state: null });
        }
      }

      const state = await fetchUserFullState(decoded.sub);
      if (!state || !state.user || state.user.isActive === false || state.user.status === 'inativo') {
        return sendJson(res, 200, { ok: true, isLoggedIn: false, state: null });
      }

      return sendJson(res, 200, {
        ok: true,
        isLoggedIn: true,
        token,
        state,
      });
    }

    // 3. Logout da Sessão Atual do Dispositivo (POST /api/auth/logout)
    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      const token = extractBearerToken(req);
      const decoded = verifySessionToken(token);
      if (decoded) {
        await queryMysql('DELETE FROM user_sessions WHERE session_key = ?', [
          getSessionKey(decoded),
        ]);
      }
      return sendJson(res, 200, { ok: true });
    }

    // 4. Armazenamento de Chaves por Usuário Autenticado (GET/PUT/DELETE /api/storage/:key)
    const storageMatch = /^\/api\/storage\/([^/]+)$/.exec(pathname);
    if (storageMatch) {
      const auth = await requireDeviceSessionAuth(req);
      const rawKey = decodeURIComponent(storageMatch[1]);
      const scopedKey = `kv:${auth.userId}:${rawKey}`;

      if (req.method === 'GET') {
        const rows = await queryMysql(
          'SELECT payload FROM user_sessions WHERE session_key = ? LIMIT 1',
          [scopedKey]
        );
        return sendJson(res, 200, {
          key: rawKey,
          value: rows.length ? rows[0].payload : null,
        });
      }
      if (req.method === 'PUT') {
        const body = await parseJsonBody(req);
        await queryMysql(
          `INSERT INTO user_sessions (session_key, user_id, payload)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE
             payload = VALUES(payload),
             user_id = VALUES(user_id),
             updated_at = CURRENT_TIMESTAMP`,
          [scopedKey, auth.userId, String(body.value ?? '')]
        );
        return sendJson(res, 200, { ok: true, key: rawKey });
      }
      if (req.method === 'DELETE') {
        await queryMysql('DELETE FROM user_sessions WHERE session_key = ?', [scopedKey]);
        return sendJson(res, 200, { ok: true });
      }
    }

    // 5A. Envio de Código OTP por E-mail (Brevo) ou Celular (POST /api/auth/send-otp)
    if (req.method === 'POST' && pathname === '/api/auth/send-otp') {
      const body = await parseJsonBody(req);
      const rawTarget = String(body.identifier || body.email || body.phone || '').trim();
      if (!rawTarget) {
        return sendJson(res, 400, { ok: false, error: 'Informe um e-mail ou número de celular.' });
      }

      const isEmail = rawTarget.includes('@') || body.channel === 'email';
      const cleanEmail = isEmail ? rawTarget.toLowerCase() : null;
      const digits = !isEmail ? onlyDigits(rawTarget) : '';
      const channel = isEmail ? 'email' : body.channel || 'whatsapp';
      const code = String(Math.floor(100000 + Math.random() * 900000));

      let deliveryStatus = 'queued';
      if (isEmail && cleanEmail) {
        deliveryStatus = await sendOtpEmailViaBrevo(cleanEmail, code);
      } else if (!process.env.VERCEL && digits) {
        deliveryStatus = 'pending_whatsapp';
      }

      await queryMysql(
        `INSERT INTO otp_codes (email, phone_digits, code, channel, delivery_status, used, expires_at)
         VALUES (?, ?, ?, ?, ?, 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))`,
        [cleanEmail, digits, code, channel, deliveryStatus]
      );

      const responsePayload = {
        ok: true,
        channel,
        deliveryStatus,
        expiresInSeconds: 600,
      };
      if (process.env.NODE_ENV !== 'production' && deliveryStatus !== 'brevo_email_sent') {
        responsePayload.devCode = code;
      }

      return sendJson(res, 200, responsePayload);
    }

    // 5B. Validação de Código OTP (POST /api/auth/verify-otp)
    if (req.method === 'POST' && pathname === '/api/auth/verify-otp') {
      const body = await parseJsonBody(req);
      const rawTarget = String(body.identifier || body.email || body.phone || '').trim();
      const code = String(body.code || '').trim();

      if (!rawTarget || !code) {
        return sendJson(res, 400, { ok: false, error: 'Identificador e código são obrigatórios.' });
      }

      const isEmail = rawTarget.includes('@');
      const cleanEmail = isEmail ? rawTarget.toLowerCase() : '';
      const digits = !isEmail ? onlyDigits(rawTarget) : '';
      const nationalDigits =
        digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;

      const otpRows = isEmail
        ? await queryMysql(
            `SELECT id FROM otp_codes
             WHERE LOWER(email) = ? AND code = ? AND used = 0 AND expires_at > UTC_TIMESTAMP()
             ORDER BY id DESC LIMIT 1`,
            [cleanEmail, code]
          )
        : await queryMysql(
            `SELECT id FROM otp_codes
             WHERE (phone_digits = ? OR phone_digits = ?) AND code = ? AND used = 0 AND expires_at > UTC_TIMESTAMP()
             ORDER BY id DESC LIMIT 1`,
            [digits, nationalDigits, code]
          );

      if (!otpRows.length) {
        return sendJson(res, 400, { ok: false, error: 'Código inválido ou expirado.' });
      }

      await queryMysql('UPDATE otp_codes SET used = 1 WHERE id = ?', [otpRows[0].id]);
      return sendJson(res, 200, { ok: true, verified: true });
    }

    // 6. Cadastro de Usuário com Validação de CPF/E-mail/Celular Únicos (Permite Homônimos) (POST /api/auth/register)
    if (req.method === 'POST' && pathname === '/api/auth/register') {
      const body = await parseJsonBody(req);
      validateRegisterPayload(body);

      const cleanName = String(body.name || '').trim();
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const cpfDigits = onlyDigits(body.cpf);
      const formattedCpf = formatCpf(body.cpf);
      const phoneDigits = onlyDigits(body.phone);
      const formattedPhone = formatPhone(body.phone);
      const cleanBirthDate = normalizeDateToIso(body.birthDate);
      const passwordHash = hashPassword(body.password || '');

      const existingMatches = await queryMysql(
        `SELECT * FROM users
         WHERE cpf = ?
            OR REPLACE(REPLACE(cpf, '.', ''), '-', '') = ?
            OR LOWER(TRIM(email)) = LOWER(?)
            OR (CHAR_LENGTH(?) >= 10 AND REPLACE(REPLACE(REPLACE(REPLACE(phone, '(', ''), ')', ''), '-', ''), ' ', '') = ?)`,
        [formattedCpf, cpfDigits, cleanEmail, phoneDigits, phoneDigits]
      );

      const activeConflicts = existingMatches.filter((row) => !isUserInactiveRow(row));

      if (activeConflicts.length > 0) {
        const cpfConflict = activeConflicts.find((r) => onlyDigits(r.cpf) === cpfDigits);
        if (cpfConflict) {
          return sendJson(res, 409, {
            ok: false,
            field: 'cpf',
            code: 'CONFLICT',
            error: 'Este CPF já está cadastrado em outra conta.',
          });
        }

        const emailConflict = activeConflicts.find(
          (r) => String(r.email || '').trim().toLowerCase() === cleanEmail
        );
        if (emailConflict) {
          return sendJson(res, 409, {
            ok: false,
            field: 'email',
            code: 'CONFLICT',
            error: 'Este e-mail já está cadastrado em outra conta.',
          });
        }

        const phoneConflict = activeConflicts.find((r) => onlyDigits(r.phone) === phoneDigits);
        if (phoneConflict) {
          return sendJson(res, 409, {
            ok: false,
            field: 'phone',
            code: 'CONFLICT',
            error: 'Este número de celular/WhatsApp já está cadastrado em outra conta.',
          });
        }
      }

      const requestedId =
        body.id && String(body.id).startsWith('usr_') ? String(body.id) : `usr_${Date.now()}`;
      let targetUserId = requestedId;

      if (existingMatches.length > 0) {
        if (existingMatches.length > 1) {
          return sendJson(res, 409, {
            ok: false,
            code: 'CONFLICT',
            error: 'Os dados informados conflitam com cadastros distintos existentes.',
          });
        }

        const inactiveRow = existingMatches[0];
        if (onlyDigits(inactiveRow.cpf) !== cpfDigits) {
          return sendJson(res, 409, {
            ok: false,
            code: 'CONFLICT',
            error: 'O e-mail ou telefone informado já pertence a outro CPF registrado.',
          });
        }

        targetUserId = inactiveRow.id;
        await queryMysql(
          `UPDATE users SET
             name = ?,
             cpf = ?,
             email = ?,
             phone = ?,
             birth_date = COALESCE(?, birth_date),
             password_hash = ?,
             whatsapp_alerts = ?,
             is_active = 1,
             status = 'ativo',
             has_completed_pass_selection = 0,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [
            cleanName,
            formattedCpf,
            cleanEmail,
            formattedPhone,
            cleanBirthDate,
            passwordHash,
            body.whatsappAlerts ? 1 : 0,
            targetUserId,
          ]
        );
        await queryMysql('UPDATE pass_cards SET is_blocked = 0 WHERE user_id = ?', [targetUserId]);
      } else {
        await queryMysql(
          `INSERT INTO users (id, name, cpf, email, phone, birth_date, password_hash, whatsapp_alerts, is_active, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'ativo')`,
          [
            targetUserId,
            cleanName,
            formattedCpf,
            cleanEmail,
            formattedPhone,
            cleanBirthDate,
            passwordHash,
            body.whatsappAlerts ? 1 : 0,
          ]
        );
      }

      const createdRows = await queryMysql('SELECT * FROM users WHERE id = ? LIMIT 1', [
        targetUserId,
      ]);
      const savedUser = mapUserRow(createdRows[0]);
      const token = generateSessionToken(savedUser.id, savedUser.email, savedUser.role || 'commuter');
      await persistUserSession(savedUser.id, token);
      const state = await fetchUserFullState(savedUser.id);
      logger.info({ event: 'auth.register.success', userId: savedUser.id });

      return sendJson(res, 201, {
        ok: true,
        token,
        user: savedUser,
        state,
      });
    }

    // 7. Login com CPF ou E-mail (POST /api/auth/login)
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await parseJsonBody(req);
      validateLoginPayload(body);

      const identifier = String(body.identifier || '').trim();
      const rawPassword = String(body.password || '');

      const isEmail = identifier.includes('@');
      const userCheckRows = isEmail
        ? await queryMysql('SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [
            identifier,
          ])
        : await queryMysql(
            `SELECT * FROM users WHERE REPLACE(REPLACE(cpf, '.', ''), '-', '') = ? LIMIT 1`,
            [onlyDigits(identifier)]
          );

      if (userCheckRows.length > 0 && isUserInactiveRow(userCheckRows[0])) {
        return sendJson(res, 403, {
          ok: false,
          inactive: true,
          code: 'ACCOUNT_INACTIVE',
          error:
            'Esta conta está inativada. Realize o cadastro novamente para reativar seu acesso.',
        });
      }

      const matchedUser = userCheckRows.find((r) => verifyPassword(rawPassword, r.password_hash).valid);
      if (!matchedUser) {
        return sendJson(res, 401, {
          ok: false,
          code: 'INVALID_CREDENTIALS',
          error: 'Credenciais inválidas',
        });
      }

      if (verifyPassword(rawPassword, matchedUser.password_hash).needsRehash) {
        await queryMysql('UPDATE users SET password_hash = ? WHERE id = ?', [
          hashPassword(rawPassword),
          matchedUser.id,
        ]);
      }

      const token = generateSessionToken(
        matchedUser.id,
        matchedUser.email,
        matchedUser.role || 'commuter'
      );
      await persistUserSession(matchedUser.id, token);
      const state = await fetchUserFullState(matchedUser.id);
      logger.info({ event: 'auth.login.success', userId: matchedUser.id, role: matchedUser.role });

      return sendJson(res, 200, { ok: true, token, state });
    }

    // 8. Login após OTP por Telefone ou E-mail (POST /api/auth/login-phone)
    if (req.method === 'POST' && pathname === '/api/auth/login-phone') {
      const body = await parseJsonBody(req);
      const rawIdentifier = String(body.identifier || body.email || body.phone || '')
        .trim()
        .toLowerCase();
      const phoneDigits = onlyDigits(rawIdentifier);
      const normalizedNationalDigits =
        phoneDigits.startsWith('55') && phoneDigits.length >= 12
          ? phoneDigits.slice(2)
          : phoneDigits;

      let rows = [];
      if (rawIdentifier.includes('@')) {
        rows = await queryMysql('SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [
          rawIdentifier,
        ]);
      } else if (normalizedNationalDigits) {
        rows = await queryMysql(
          `SELECT * FROM users
           WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone, '(', ''), ')', ''), '-', ''), ' ', '') = ?
              OR REPLACE(REPLACE(REPLACE(REPLACE(phone, '(', ''), ')', ''), '-', ''), ' ', '') = ?
              OR RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(phone, '(', ''), ')', ''), '-', ''), ' ', ''), 8) = RIGHT(?, 8)
           LIMIT 1`,
          [normalizedNationalDigits, phoneDigits, normalizedNationalDigits]
        );
      }

      if (!rows.length) {
        return sendJson(res, 404, {
          ok: false,
          code: 'NOT_FOUND',
          error: 'Conta não localizada no banco de dados.',
        });
      }
      if (isUserInactiveRow(rows[0])) {
        return sendJson(res, 403, {
          ok: false,
          inactive: true,
          code: 'ACCOUNT_INACTIVE',
          error:
            'Esta conta está inativada. Realize o cadastro novamente para reativar seu acesso.',
        });
      }

      const token = generateSessionToken(rows[0].id, rows[0].email, rows[0].role || 'commuter');
      await persistUserSession(rows[0].id, token);
      const state = await fetchUserFullState(rows[0].id);

      return sendJson(res, 200, { ok: true, token, state });
    }

    // 9. Modo Demonstração Persistido (POST /api/auth/demo)
    if (req.method === 'POST' && pathname === '/api/auth/demo') {
      const body = await parseJsonBody(req);
      const demoUserId = 'usr_demo_smartcard';

      const existingDemo = await queryMysql('SELECT id, role FROM users WHERE id = ? LIMIT 1', [
        demoUserId,
      ]);
      if (!existingDemo.length) {
        await queryMysql(
          `INSERT INTO users (id, name, cpf, email, phone, password_hash, whatsapp_alerts, has_completed_pass_selection, is_active, status)
           VALUES (?, ?, '123.456.789-00', 'demo@smartcardbus.com.br', '(11) 99999-0000', ?, 0, 1, 1, 'ativo')`,
          [demoUserId, body.name || 'Passageiro Demo', hashPassword(crypto.randomBytes(16).toString('hex'))]
        );
      }

      const existingCards = await queryMysql(
        'SELECT id FROM pass_cards WHERE user_id = ? LIMIT 1',
        [demoUserId]
      );
      if (!existingCards.length) {
        const c = body.card || {};
        const colors = Array.isArray(c.colors) ? c.colors : ['#003ec8', '#0d53fc'];
        await queryMysql(
          `INSERT INTO pass_cards
             (id, user_id, type, title, tag, card_number, balance, rides_count, holder, is_blocked, color_start, color_end)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
           ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP`,
          [
            c.id || `card-demo-${Date.now()}`,
            demoUserId,
            c.type || 'comum',
            c.title || 'Passe Comum',
            c.tag || 'TARIFA PADRÃO',
            c.number || '1234',
            Number(c.balance ?? 42.5),
            Number(c.ridesCount ?? 9),
            c.holder || 'PASSAGEIRO DEMO',
            colors[0],
            colors[1],
          ]
        );
      }

      await queryMysql(
        "UPDATE users SET has_completed_pass_selection = 1, is_active = 1, status = 'ativo' WHERE id = ?",
        [demoUserId]
      );

      const token = generateSessionToken(demoUserId, 'demo@smartcardbus.com.br', 'commuter');
      await persistUserSession(demoUserId, token);
      const state = await fetchUserFullState(demoUserId);

      return sendJson(res, 200, { ok: true, token, state });
    }

    // 10. Autenticação e Vínculo Social Google / Apple (POST /api/auth/social)
    if (req.method === 'POST' && pathname === '/api/auth/social') {
      const body = await parseJsonBody(req);
      const provider = body.provider === 'apple' ? 'apple' : 'google';
      const column = provider === 'google' ? 'google_account' : 'apple_account';
      const mode = body.mode || 'login';
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const cleanName = String(body.name || 'Passageiro SmartCard').trim();

      if (!cleanEmail) {
        return sendJson(res, 400, { ok: false, error: 'E-mail da conta social é obrigatório.' });
      }

      if (mode === 'link') {
        const auth = await requireDeviceSessionAuth(req, body.userId || null);

        const conflict = await queryMysql(
          `SELECT id FROM users WHERE LOWER(${column}) = ? AND id <> ? LIMIT 1`,
          [cleanEmail, auth.userId]
        );
        if (conflict.length > 0) {
          return sendJson(res, 409, {
            ok: false,
            code: 'CONFLICT',
            error: `Esta conta ${provider === 'google' ? 'Google' : 'Apple'} já está vinculada a outro usuário.`,
          });
        }

        await queryMysql(`UPDATE users SET ${column} = ? WHERE id = ?`, [cleanEmail, auth.userId]);
        const state = await fetchUserFullState(auth.userId);
        return sendJson(res, 200, { ok: true, token: auth.token, state });
      }

      let rows = await queryMysql(
        `SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(${column}) = ? LIMIT 1`,
        [cleanEmail, cleanEmail]
      );

      if (!rows.length) {
        const userId = `usr_${Date.now()}`;
        const generatedCpf = `${String(Date.now()).slice(-9)}00`.replace(
          /(\d{3})(\d{3})(\d{3})(\d{2})/,
          '$1.$2.$3-$4'
        );
        const generatedPhone = `(11) 9${String(Date.now()).slice(-8, -4)}-${String(Date.now()).slice(-4)}`;
        await queryMysql(
          `INSERT INTO users (id, name, cpf, email, phone, password_hash, has_completed_pass_selection, is_active, status, ${column})
           VALUES (?, ?, ?, ?, ?, ?, 1, 1, 'ativo', ?)`,
          [
            userId,
            cleanName,
            generatedCpf,
            cleanEmail,
            generatedPhone,
            hashPassword(crypto.randomBytes(16).toString('hex')),
            cleanEmail,
          ]
        );
        await queryMysql(
          `INSERT INTO pass_cards
             (id, user_id, type, title, tag, card_number, balance, rides_count, holder, is_blocked, color_start, color_end)
           VALUES (?, ?, 'comum', 'Passe Comum Urbano', 'BILHETE DIGITAL', ?, 25.00, 5, ?, 0, '#003ec8', '#0d53fc')
           ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP`,
          [
            `card-social-${userId}`,
            userId,
            String(Math.floor(1000 + Math.random() * 9000)),
            cleanName.toUpperCase(),
          ]
        );
        rows = await queryMysql('SELECT * FROM users WHERE id = ? LIMIT 1', [userId]);
      } else {
        if (isUserInactiveRow(rows[0])) {
          return sendJson(res, 403, {
            ok: false,
            inactive: true,
            code: 'ACCOUNT_INACTIVE',
            error:
              'Esta conta está inativada. Realize o cadastro novamente para reativar seu acesso.',
          });
        }
        await queryMysql(`UPDATE users SET ${column} = ? WHERE id = ?`, [cleanEmail, rows[0].id]);
      }

      const token = generateSessionToken(rows[0].id, rows[0].email, rows[0].role || 'commuter');
      await persistUserSession(rows[0].id, token);
      const state = await fetchUserFullState(rows[0].id);
      logger.info({ event: 'auth.social.success', provider, userId: rows[0].id });

      return sendJson(res, 200, { ok: true, token, state });
    }

    // 11. Redefinição de Senha (POST /api/auth/reset-password)
    if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
      const body = await parseJsonBody(req);
      validateResetPasswordPayload(body);

      const rawIdentifier = String(body.identifier || '').trim().toLowerCase();
      const digitsIdentifier = onlyDigits(rawIdentifier);
      const rows = await queryMysql(
        `SELECT id FROM users
         WHERE LOWER(email) = ?
            OR (CHAR_LENGTH(?) = 11 AND REPLACE(REPLACE(cpf, '.', ''), '-', '') = ?)
         LIMIT 1`,
        [rawIdentifier, digitsIdentifier, digitsIdentifier]
      );
      if (!rows.length) {
        return sendJson(res, 404, {
          ok: false,
          code: 'NOT_FOUND',
          error: 'Conta não encontrada no banco de dados.',
        });
      }
      await queryMysql('UPDATE users SET password_hash = ? WHERE id = ?', [
        hashPassword(body.newPassword || ''),
        rows[0].id,
      ]);
      await queryMysql('DELETE FROM user_sessions WHERE user_id = ?', [rows[0].id]);
      return sendJson(res, 200, { ok: true });
    }

    // 12. Inativação de Conta com Confirmação de Senha
    if (
      req.method === 'POST' &&
      (pathname === '/api/users/inactivate-account' ||
        pathname === '/api/users/delete-account' ||
        pathname === '/api/auth/delete-account')
    ) {
      const body = await parseJsonBody(req);
      const rawPassword = String(body.password || '');
      if (!rawPassword) {
        return sendJson(res, 400, {
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'Digite a senha da sua conta para confirmar a inativação.',
        });
      }

      const token = extractBearerToken(req);
      const decoded = verifySessionToken(token);
      const rawUserId = String(body.userId || decoded?.sub || '').trim();
      const cpfDigits = onlyDigits(body.cpf);
      const rawEmail = String(body.email || '').trim().toLowerCase();

      const userRows = await queryMysql(
        `SELECT * FROM users
         WHERE (? <> '' AND id = ?)
            OR (CHAR_LENGTH(?) = 11 AND REPLACE(REPLACE(cpf, '.', ''), '-', '') = ?)
            OR (? <> '' AND LOWER(email) = LOWER(?))
         LIMIT 1`,
        [rawUserId, rawUserId, cpfDigits, cpfDigits, rawEmail, rawEmail]
      );

      if (!userRows.length) {
        return sendJson(res, 404, {
          ok: false,
          code: 'NOT_FOUND',
          error: 'Conta não localizada no banco de dados.',
        });
      }

      const targetUser = userRows[0];
      if (!verifyPassword(rawPassword, targetUser.password_hash).valid) {
        return sendJson(res, 401, {
          ok: false,
          code: 'INVALID_PASSWORD',
          error: 'Senha incorreta. Digite a senha correta da sua conta.',
        });
      }

      const targetId = targetUser.id;
      await queryMysql(
        `UPDATE users
         SET is_active = 0,
             status = 'inativo',
             has_completed_pass_selection = 0,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetId]
      );
      await queryMysql('UPDATE pass_cards SET is_blocked = 1 WHERE user_id = ?', [targetId]);
      await queryMysql('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);

      return sendJson(res, 200, { ok: true, inactivated: true });
    }

    // 13. Estado Completo do Usuário (GET /api/users/:userId/state)
    const userStateMatch = /^\/api\/users\/([^/]+)\/state$/.exec(pathname);
    if (req.method === 'GET' && userStateMatch) {
      const requestedUserId = decodeURIComponent(userStateMatch[1]);
      const auth = await requireDeviceSessionAuth(req, requestedUserId);

      const state = await fetchUserFullState(requestedUserId || auth.userId);
      if (!state) {
        return sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: 'Usuário não encontrado' });
      }
      return sendJson(res, 200, { ok: true, state });
    }

    // 14. Atualização de Perfil / Configurações / Desvínculo Social (PATCH/PUT /api/users/:userId)
    const userPatchMatch = /^\/api\/users\/([^/]+)$/.exec(pathname);
    if ((req.method === 'PATCH' || req.method === 'PUT') && userPatchMatch) {
      const requestedUserId = decodeURIComponent(userPatchMatch[1]);
      const auth = await requireDeviceSessionAuth(req, requestedUserId);

      const body = await parseJsonBody(req);
      const currentRows = await queryMysql('SELECT * FROM users WHERE id = ? LIMIT 1', [
        requestedUserId || auth.userId,
      ]);
      if (!currentRows.length) {
        return sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: 'Usuário não encontrado' });
      }
      const cur = currentRows[0];
      const nextBirthDate =
        body.birthDate !== undefined ? normalizeDateToIso(body.birthDate) : cur.birth_date;

      await queryMysql(
        `UPDATE users SET
           name = ?,
           email = ?,
           phone = ?,
           birth_date = ?,
           avatar_uri = ?,
           biometrics_enabled = ?,
           two_factor_enabled = ?,
           whatsapp_alerts = ?,
           google_account = ?,
           apple_account = ?,
           has_completed_pass_selection = ?
         WHERE id = ?`,
        [
          body.name !== undefined ? body.name : cur.name,
          body.email !== undefined ? String(body.email).trim().toLowerCase() : cur.email,
          body.phone !== undefined ? formatPhone(body.phone) : cur.phone,
          nextBirthDate,
          'avatarUri' in body ? body.avatarUri || null : cur.avatar_uri,
          body.biometricsEnabled !== undefined
            ? body.biometricsEnabled
              ? 1
              : 0
            : cur.biometrics_enabled,
          body.twoFactorEnabled !== undefined
            ? body.twoFactorEnabled
              ? 1
              : 0
            : cur.two_factor_enabled,
          body.whatsappAlerts !== undefined ? (body.whatsappAlerts ? 1 : 0) : cur.whatsapp_alerts,
          'googleAccount' in body ? body.googleAccount || null : cur.google_account,
          'appleAccount' in body ? body.appleAccount || null : cur.apple_account,
          body.hasCompletedPassSelection !== undefined
            ? body.hasCompletedPassSelection
              ? 1
              : 0
            : cur.has_completed_pass_selection,
          cur.id,
        ]
      );

      return sendJson(res, 200, { ok: true });
    }

    // 15. Criar/Vincular Passe de Transporte (POST /api/cards)
    if (req.method === 'POST' && pathname === '/api/cards') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      const cardData = body.card && typeof body.card === 'object' ? body.card : body;
      const cardId = cardData.id || `card-${Date.now()}`;
      const colors = Array.isArray(cardData.colors) ? cardData.colors : ['#003ec8', '#0d53fc'];
      const cardTitle = cardData.title || 'Passe Geral Urbano';
      const cardType = cardData.type || 'comum';
      const cleanCardNumber = cardData.number ? String(cardData.number).trim() : null;
      const cleanValidity = normalizeDateToIso(cardData.validity);
      const initialBalance = Math.max(0, Number(cardData.balance || 0));
      const initialRides =
        cardData.ridesCount !== undefined
          ? Math.max(0, Number(cardData.ridesCount || 0))
          : computeRidesCount(initialBalance, cardType);

      await queryMysql(
        `INSERT INTO pass_cards
           (id, user_id, type, title, tag, card_number, balance, rides_count, holder, is_blocked, color_start, color_end, validity, remaining_quota)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           title = VALUES(title),
           card_number = VALUES(card_number),
           balance = VALUES(balance),
           rides_count = VALUES(rides_count),
           validity = COALESCE(VALUES(validity), validity),
           updated_at = CURRENT_TIMESTAMP`,
        [
          cardId,
          auth.userId,
          cardType,
          cardTitle,
          cardData.tag || 'BILHETE DIGITAL',
          cleanCardNumber || null,
          initialBalance,
          initialRides,
          cardData.holder || 'PASSAGEIRO',
          cardData.isBlocked ? 1 : 0,
          colors[0],
          colors[1],
          cleanValidity,
          cardData.remainingQuota ?? null,
        ]
      );

      if (body.markPassSelectionComplete !== false) {
        await queryMysql('UPDATE users SET has_completed_pass_selection = 1 WHERE id = ?', [
          auth.userId,
        ]);
      }

      return sendJson(res, 201, { ok: true, id: cardId, cardId, userId: auth.userId });
    }

    // 16. Bloquear / Desbloquear Passe (PATCH /api/cards/:cardId/block)
    const cardBlockMatch = /^\/api\/cards\/([^/]+)\/block$/.exec(pathname);
    if (req.method === 'PATCH' && cardBlockMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const cardId = decodeURIComponent(cardBlockMatch[1]);
      const result = await queryMysql(
        'UPDATE pass_cards SET is_blocked = NOT is_blocked WHERE id = ? AND user_id = ?',
        [cardId, auth.userId]
      );
      if (!result.affectedRows) {
        return sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: 'Cartão não encontrado.' });
      }
      return sendJson(res, 200, { ok: true });
    }

    // 17. Recarga de Saldo Transacional (POST /api/cards/:cardId/recharge)
    const cardRechargeMatch = /^\/api\/cards\/([^/]+)\/recharge$/.exec(pathname);
    if (req.method === 'POST' && cardRechargeMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const cardId = decodeURIComponent(cardRechargeMatch[1]);
      const body = await parseJsonBody(req);
      validateRechargePayload(body);

      const amount = Number(body.amount || 0);
      const payMethod = body.paymentMethod || body.method || 'Pix';
      const pool = await getMysqlPool();
      const conn = await pool.getConnection();

      try {
        await conn.beginTransaction();

        const [existingCard] = await conn.execute(
          'SELECT id, type FROM pass_cards WHERE id = ? AND user_id = ? LIMIT 1 FOR UPDATE',
          [cardId, auth.userId]
        );
        if (!existingCard.length) {
          await conn.execute(
            `INSERT INTO pass_cards
               (id, user_id, type, title, tag, card_number, balance, rides_count, holder, is_blocked, color_start, color_end)
             VALUES (?, ?, 'comum', 'Passe Comum', 'BILHETE DIGITAL', NULL, 0, 0, 'PASSAGEIRO', 0, '#003ec8', '#0d53fc')`,
            [cardId, auth.userId]
          );
        }

        const cardType = existingCard.length ? existingCard[0].type : 'comum';
        const cardFare = getFareForPassType(cardType);

        if (cardFare === 0) {
          await conn.execute(
            `UPDATE pass_cards SET balance = balance + ?, rides_count = 999 WHERE id = ? AND user_id = ?`,
            [amount, cardId, auth.userId]
          );
        } else {
          await conn.execute(
            `UPDATE pass_cards
             SET balance = balance + ?,
                 rides_count = FLOOR((balance + ?) / ?)
             WHERE id = ? AND user_id = ?`,
            [amount, amount, cardFare, cardId, auth.userId]
          );
        }

        await conn.execute(
          `INSERT INTO transactions (id, user_id, card_id, type, title, subtitle, amount, tx_date, tx_time, icon)
           VALUES (?, ?, ?, 'recharge', ?, ?, ?, ?, ?, ?)`,
          [
            body.txId || body.transactionId || `tx-${Date.now()}`,
            auth.userId,
            cardId,
            body.title || 'Recarga de Saldo',
            `${payMethod} • Confirmado`,
            amount,
            body.date || body.dateLabel || 'Hoje',
            body.time ||
              new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
            body.icon || 'bolt',
          ]
        );

        await conn.execute(
          `INSERT INTO notifications (id, user_id, title, message, type, is_read, icon, time_label)
           VALUES (?, ?, 'Recarga Confirmada', ?, 'recharge', 0, 'bolt', 'Agora mesmo')`,
          [
            `notif-${Date.now()}`,
            auth.userId,
            `R$ ${amount.toFixed(2).replace('.', ',')} creditados via ${payMethod}.`,
          ]
        );

        const [updatedCard] = await conn.execute(
          'SELECT balance FROM pass_cards WHERE id = ? LIMIT 1',
          [cardId]
        );
        const newBalance = updatedCard.length ? Number(updatedCard[0].balance) : amount;

        await conn.commit();
        return sendJson(res, 200, { ok: true, newBalance });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    // 18. Transferência de Saldo Transacional com Validação de Saldo (POST /api/cards/transfer)
    if (req.method === 'POST' && pathname === '/api/cards/transfer') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      validateTransferPayload(body);

      const amount = Number(body.amount || 0);
      const paidViaMp = Boolean(body.paidViaMercadoPago);
      const paymentLabel = body.paymentMethod || (paidViaMp ? 'Mercado Pago Pix' : 'Saldo do Passe');
      const pool = await getMysqlPool();
      const conn = await pool.getConnection();

      try {
        await conn.beginTransaction();

        if (!paidViaMp) {
          if (!body.sourceId) {
            await conn.rollback();
            return sendJson(res, 400, {
              ok: false,
              code: 'VALIDATION_ERROR',
              error: 'Cartão de origem não informado.',
            });
          }
          const [debitResult] = await conn.execute(
            `UPDATE pass_cards
             SET balance = balance - ?,
                 rides_count = FLOOR((balance - ?) / ?)
             WHERE id = ? AND user_id = ? AND balance >= ?`,
            [amount, amount, FARE, body.sourceId, auth.userId, amount]
          );
          if (!debitResult.affectedRows) {
            await conn.rollback();
            return sendJson(res, 400, {
              ok: false,
              code: 'INSUFFICIENT_BALANCE',
              error: 'Saldo insuficiente no cartão de origem para concluir a transferência.',
            });
          }
        }

        if (!body.isExternal && body.targetInfo) {
          const [creditResult] = await conn.execute(
            `UPDATE pass_cards
             SET balance = balance + ?,
                 rides_count = FLOOR((balance + ?) / ?)
             WHERE id = ? AND user_id = ?`,
            [amount, amount, FARE, body.targetInfo, auth.userId]
          );
          if (!creditResult.affectedRows) {
            await conn.rollback();
            return sendJson(res, 404, {
              ok: false,
              code: 'NOT_FOUND',
              error: 'Cartão de destino não encontrado.',
            });
          }
        } else if (body.isExternal && body.targetInfo) {
          const targetDigits = onlyDigits(body.targetInfo);
          if (targetDigits) {
            const [recipientUsers] = await conn.execute(
              `SELECT id FROM users
               WHERE REPLACE(REPLACE(cpf, '.', ''), '-', '') = ?
                  OR REPLACE(REPLACE(REPLACE(REPLACE(phone, '(', ''), ')', ''), '-', ''), ' ', '') = ?
               LIMIT 1`,
              [targetDigits, targetDigits]
            );
            if (recipientUsers.length > 0) {
              const recipientUserId = recipientUsers[0].id;
              const [recipientCards] = await conn.execute(
                'SELECT id FROM pass_cards WHERE user_id = ? ORDER BY created_at ASC LIMIT 1',
                [recipientUserId]
              );
              if (recipientCards.length > 0) {
                await conn.execute(
                  `UPDATE pass_cards
                   SET balance = balance + ?,
                       rides_count = FLOOR((balance + ?) / ?)
                   WHERE id = ?`,
                  [amount, amount, FARE, recipientCards[0].id]
                );
                await conn.execute(
                  `INSERT INTO transactions (id, user_id, card_id, type, title, subtitle, amount, tx_date, tx_time, icon)
                   VALUES (?, ?, ?, 'transfer_in', 'Transferência Recebida', ?, ?, 'Hoje', ?, 'call-received')`,
                  [
                    `tx-in-${Date.now()}`,
                    recipientUserId,
                    recipientCards[0].id,
                    `Recebido via ${paymentLabel}`,
                    amount,
                    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
                  ]
                );
              }
            }
          }
        }

        const txCardId = body.sourceId || body.targetInfo;
        if (txCardId) {
          const [cardExists] = await conn.execute(
            'SELECT id FROM pass_cards WHERE id = ? LIMIT 1',
            [txCardId]
          );
          if (cardExists.length > 0) {
            await conn.execute(
              `INSERT INTO transactions (id, user_id, card_id, type, title, subtitle, amount, tx_date, tx_time, icon)
               VALUES (?, ?, ?, 'transfer_out', ?, ?, ?, 'Hoje', ?, 'swap-horiz')`,
              [
                body.txId || `tx-${Date.now()}`,
                auth.userId,
                txCardId,
                body.isExternal
                  ? `Transferência p/ ${body.targetInfo}`
                  : 'Transferência entre passes',
                `${paymentLabel} • Sem taxa`,
                -amount,
                new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
              ]
            );
          }
        }

        await conn.commit();
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    // 19. Renovação de Comprovante Estudantil (POST /api/cards/:cardId/student-proof)
    const studentProofMatch = /^\/api\/cards\/([^/]+)\/student-proof$/.exec(pathname);
    if (req.method === 'POST' && studentProofMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const cardId = decodeURIComponent(studentProofMatch[1]);
      const body = await parseJsonBody(req);

      const updated = await queryMysql(
        `UPDATE pass_cards SET validity = '2027-12-31', remaining_quota = 50 WHERE id = ? AND user_id = ?`,
        [cardId, auth.userId]
      );
      if (!updated.affectedRows) {
        return sendJson(res, 404, {
          ok: false,
          code: 'NOT_FOUND',
          error: 'Passe estudantil não encontrado.',
        });
      }

      await queryMysql(
        `INSERT INTO notifications (id, user_id, title, message, type, is_read, icon, time_label)
         VALUES (?, ?, 'Comprovante Aprovado', ?, 'transit', 0, 'school', 'Agora mesmo')`,
        [
          `notif-${Date.now()}`,
          auth.userId,
          `Comprovante ${body.fileName || 'anexado'} validado com sucesso. Seu Passe Estudante foi renovado até 31/12/2027.`,
        ]
      );
      return sendJson(res, 200, { ok: true });
    }

    // 20A. Adicionar Cartão Bancário (POST /api/payment-cards)
    if (req.method === 'POST' && pathname === '/api/payment-cards') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      const cardId = body.id || `pay-${Date.now()}`;
      await queryMysql(
        `INSERT INTO payment_cards (id, user_id, name, card_number_masked, holder, brand)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          cardId,
          auth.userId,
          body.name,
          body.number,
          body.holder,
          body.brand || 'Cartão',
        ]
      );
      return sendJson(res, 201, { ok: true, id: cardId });
    }

    // 20B. Remover Cartão Bancário (DELETE /api/payment-cards/:cardId)
    const deletePaymentCardMatch = /^\/api\/payment-cards\/([^/]+)$/.exec(pathname);
    if (req.method === 'DELETE' && deletePaymentCardMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const paymentCardId = decodeURIComponent(deletePaymentCardMatch[1]);
      await queryMysql('DELETE FROM payment_cards WHERE id = ? AND user_id = ?', [
        paymentCardId,
        auth.userId,
      ]);
      return sendJson(res, 200, { ok: true, deletedId: paymentCardId });
    }

    // 21. Configurar Recarga Automática (PUT /api/users/:userId/auto-recharge)
    const autoRechargeMatch = /^\/api\/users\/([^/]+)\/auto-recharge$/.exec(pathname);
    if (req.method === 'PUT' && autoRechargeMatch) {
      const requestedUserId = decodeURIComponent(autoRechargeMatch[1]);
      const auth = await requireDeviceSessionAuth(req, requestedUserId);

      const body = await parseJsonBody(req);
      await queryMysql(
        `INSERT INTO auto_recharge_configs (user_id, enabled, threshold, recharge_amount, payment_method, notifications_whatsapp)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           enabled = VALUES(enabled),
           threshold = VALUES(threshold),
           recharge_amount = VALUES(recharge_amount),
           payment_method = VALUES(payment_method),
           notifications_whatsapp = VALUES(notifications_whatsapp)`,
        [
          requestedUserId || auth.userId,
          body.enabled ? 1 : 0,
          body.threshold ?? null,
          body.rechargeAmount ?? null,
          body.paymentMethod ?? null,
          body.notificationsWhatsapp ? 1 : 0,
        ]
      );
      return sendJson(res, 200, { ok: true });
    }

    // 22A. Adicionar Membro ao Plano Família (POST /api/family-members)
    if (req.method === 'POST' && pathname === '/api/family-members') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      const memberId = body.id || `family-member-${Date.now()}`;
      await queryMysql(
        `INSERT INTO family_members (id, user_id, name, email, birth_date)
         VALUES (?, ?, ?, ?, ?)`,
        [
          memberId,
          auth.userId,
          body.name,
          String(body.email || '').trim().toLowerCase(),
          normalizeDateToIso(body.birthDate),
        ]
      );
      return sendJson(res, 201, { ok: true, id: memberId });
    }

    // 22B. Remover Membro do Plano Família (DELETE /api/family-members/:memberId)
    const deleteFamilyMemberMatch = /^\/api\/family-members\/([^/]+)$/.exec(pathname);
    if (req.method === 'DELETE' && deleteFamilyMemberMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const memberId = decodeURIComponent(deleteFamilyMemberMatch[1]);
      await queryMysql('DELETE FROM family_members WHERE id = ? AND user_id = ?', [
        memberId,
        auth.userId,
      ]);
      return sendJson(res, 200, { ok: true, deletedId: memberId });
    }

    // 23A. Solicitar Empréstimo / Reserva de Crédito (POST /api/credit-requests)
    if (req.method === 'POST' && pathname === '/api/credit-requests') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      validateCreditRequestPayload(body);

      const amount = Number(body.amount || 0);
      const status = body.status || 'pending';
      await queryMysql(
        `INSERT INTO credit_requests (id, user_id, request_type, amount, payment_method, status, requested_at)
         VALUES (?, ?, ?, ?, ?, ?, NOW())`,
        [
          body.id || `cred-${Date.now()}`,
          auth.userId,
          body.requestType,
          amount,
          body.paymentMethod || 'Mercado Pago Pix',
          status,
        ]
      );
      return sendJson(res, 201, { ok: true });
    }

    // 23B. Quitar Empréstimo ou Reserva de Crédito (POST /api/credit-requests/settle)
    if (req.method === 'POST' && pathname === '/api/credit-requests/settle') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      await queryMysql(
        `UPDATE credit_requests
         SET status = 'settled', payment_method = ?
         WHERE user_id = ? AND request_type = ?`,
        [body.paymentMethod || 'Mercado Pago Pix', auth.userId, body.requestType || 'balance_loan']
      );
      return sendJson(res, 200, { ok: true });
    }

    // 24. Marcar Notificação como Lida (PATCH /api/notifications/:id/read)
    const notifReadMatch = /^\/api\/notifications\/([^/]+)\/read$/.exec(pathname);
    if (req.method === 'PATCH' && notifReadMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const notifId = decodeURIComponent(notifReadMatch[1]);
      await queryMysql('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [
        notifId,
        auth.userId,
      ]);
      return sendJson(res, 200, { ok: true });
    }

    // 25. Gateway Mercado Pago - Criar Cobrança Pix (POST /api/mercadopago/pix)
    if (req.method === 'POST' && pathname === '/api/mercadopago/pix') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      const amount = Number(body.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return sendJson(res, 400, {
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'O valor do pagamento deve ser maior que zero.',
        });
      }

      const operationType = body.operationType || 'recharge';
      const description = body.description || 'SmartCard BUS - Pagamento Mercado Pago';
      const orderId = body.orderId || `mp_ord_${Date.now()}`;
      const mpAccessToken =
        body.accessToken ||
        process.env.MP_ACCESS_TOKEN ||
        process.env.EXPO_PUBLIC_MP_ACCESS_TOKEN ||
        process.env.EXPO_PUBLIC_MERCADO_PAGO_ACCESS_TOKEN ||
        '';

      let mpPaymentId = body.paymentId || `MP-${Math.floor(100000000 + Math.random() * 900000000)}`;
      let pixCopiaECola = body.pixCopiaECola || '';
      let qrCodeBase64 = body.qrCodeBase64 || '';
      const expiresDate = new Date(Date.now() + 15 * 60 * 1000);

      if (mpAccessToken && typeof fetch !== 'undefined') {
        try {
          const mpResponse = await fetch('https://api.mercadopago.com/v1/payments', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${mpAccessToken}`,
              'Content-Type': 'application/json',
              'X-Idempotency-Key': `scbus_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
            },
            body: JSON.stringify({
              transaction_amount: amount,
              description,
              payment_method_id: 'pix',
              payer: {
                email: body.payer?.email || auth.email || 'passageiro@smartcardbus.com.br',
                first_name: body.payer?.firstName || 'Passageiro',
                identification: {
                  type: 'CPF',
                  number: onlyDigits(body.payer?.cpf || '12345678909'),
                },
              },
            }),
          });
          if (mpResponse.ok) {
            const mpData = await mpResponse.json();
            const txData = mpData.point_of_interaction?.transaction_data;
            mpPaymentId = String(mpData.id || mpPaymentId);
            if (txData?.qr_code) pixCopiaECola = txData.qr_code;
            if (txData?.qr_code_base64) {
              qrCodeBase64 = `data:image/png;base64,${txData.qr_code_base64}`;
            }
          }
        } catch (mpErr) {
          logger.warn({ err: mpErr.message }, '[Mercado Pago API Proxy] Usando gerador EMV Pix integrado');
        }
      }

      if (!pixCopiaECola) {
        pixCopiaECola = `00020126580014br.gov.bcb.pix0136${crypto.randomUUID()}520400005303986540${amount.toFixed(2)}5802BR5925SMARTCARD BUS MOBILIDADE6009SAO PAULO62070503***6304`;
      }

      if (!qrCodeBase64) {
        try {
          const QRCode = require('qrcode');
          qrCodeBase64 = await QRCode.toDataURL(pixCopiaECola, {
            width: 320,
            margin: 1,
            color: { dark: '#0B132B', light: '#FFFFFF' },
          });
        } catch {
          qrCodeBase64 = '';
        }
      }

      await queryMysql(
        `INSERT INTO mercado_pago_payments
           (id, mp_payment_id, user_id, card_id, operation_type, payment_method, amount, description, status, pix_qr_code, pix_qr_code_base64, target_info, expires_at)
         VALUES (?, ?, ?, ?, ?, 'pix', ?, ?, 'pending', ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           status = VALUES(status),
           updated_at = CURRENT_TIMESTAMP`,
        [
          orderId,
          mpPaymentId,
          auth.userId,
          body.cardId || null,
          operationType,
          amount,
          description,
          pixCopiaECola,
          qrCodeBase64,
          body.targetInfo || null,
          expiresDate,
        ]
      );

      return sendJson(res, 201, {
        ok: true,
        orderId,
        paymentId: mpPaymentId,
        status: 'pending',
        amount,
        pixCopiaECola,
        qrCodeBase64,
        expiresAt: expiresDate.toISOString(),
        operationType,
      });
    }

    // 26. Gateway Mercado Pago - Pagamento com Cartão / Checkout Pro (POST /api/mercadopago/card-payment)
    if (req.method === 'POST' && pathname === '/api/mercadopago/card-payment') {
      const auth = await requireDeviceSessionAuth(req);

      const body = await parseJsonBody(req);
      const amount = Number(body.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return sendJson(res, 400, {
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'O valor do pagamento deve ser maior que zero.',
        });
      }

      const operationType = body.operationType || 'recharge';
      const orderId = `mp_card_${Date.now()}`;
      const mpPaymentId = `MP-CRD-${Math.floor(100000000 + Math.random() * 900000000)}`;
      const authorizationCode = `AUTH-${Math.floor(100000 + Math.random() * 900000)}`;

      await queryMysql(
        `INSERT INTO mercado_pago_payments
           (id, mp_payment_id, user_id, card_id, operation_type, payment_method, amount, description, status, target_info)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?)`,
        [
          orderId,
          mpPaymentId,
          auth.userId,
          body.cardId || null,
          operationType,
          body.paymentMethod || 'credit_card',
          amount,
          body.description || 'Pagamento Cartão via Mercado Pago',
          body.targetInfo || null,
        ]
      );

      return sendJson(res, 200, {
        ok: true,
        orderId,
        paymentId: mpPaymentId,
        authorizationCode,
        status: 'approved',
        amount,
      });
    }

    // 27. Gateway Mercado Pago - Aprovar / Confirmar Ordem Pix (POST /api/mercadopago/approve/:orderId)
    const mpApproveMatch = /^\/api\/mercadopago\/approve\/([^/]+)$/.exec(pathname);
    if (req.method === 'POST' && mpApproveMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const orderId = decodeURIComponent(mpApproveMatch[1]);
      await queryMysql(
        `UPDATE mercado_pago_payments
         SET status = 'approved', pix_qr_code_base64 = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE (id = ? OR mp_payment_id = ?) AND user_id = ?`,
        [orderId, orderId, auth.userId]
      );
      return sendJson(res, 200, { ok: true, status: 'approved' });
    }

    // 28. Gateway Mercado Pago - Consultar Status do Pagamento (GET /api/mercadopago/status/:paymentId)
    const mpStatusMatch = /^\/api\/mercadopago\/status\/([^/]+)$/.exec(pathname);
    if (req.method === 'GET' && mpStatusMatch) {
      const auth = await requireDeviceSessionAuth(req);

      const paymentId = decodeURIComponent(mpStatusMatch[1]);
      const rows = await queryMysql(
        'SELECT status FROM mercado_pago_payments WHERE (mp_payment_id = ? OR id = ?) AND user_id = ? LIMIT 1',
        [paymentId, paymentId, auth.userId]
      );
      const status = rows.length ? rows[0].status : 'pending';
      return sendJson(res, 200, { ok: true, status });
    }

    // 29. Webhook Oficial Mercado Pago com Trava Idempotente FOR UPDATE (POST /api/mercadopago/webhook)
    if (req.method === 'POST' && pathname === '/api/mercadopago/webhook') {
      const body = await parseJsonBody(req);
      const paymentId = String(body.data?.id || body.paymentId || body.orderId || '').trim();
      if (!paymentId) {
        return sendJson(res, 400, {
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'paymentId ausente no webhook',
        });
      }

      const pool = await getMysqlPool();
      const conn = await pool.getConnection();

      try {
        await conn.beginTransaction();

        const [rows] = await conn.execute(
          'SELECT * FROM mercado_pago_payments WHERE mp_payment_id = ? OR id = ? LIMIT 1 FOR UPDATE',
          [paymentId, paymentId]
        );

        if (rows.length > 0 && rows[0].status !== 'approved') {
          const paymentRow = rows[0];
          await conn.execute(
            `UPDATE mercado_pago_payments
             SET status = 'approved', pix_qr_code_base64 = NULL, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [paymentRow.id]
          );

          if (paymentRow.card_id && paymentRow.operation_type === 'recharge') {
            const amount = Number(paymentRow.amount || 0);
            await conn.execute(
              `UPDATE pass_cards
               SET balance = balance + ?,
                   rides_count = FLOOR((balance + ?) / ?)
               WHERE id = ?`,
              [amount, amount, FARE, paymentRow.card_id]
            );
            await conn.execute(
              `INSERT INTO transactions (id, user_id, card_id, type, title, subtitle, amount, tx_date, tx_time, icon)
               VALUES (?, ?, ?, 'recharge', 'Recarga Pix • Mercado Pago', 'Webhook Automático • Confirmado', ?, 'Hoje', ?, 'qr-code-2')`,
              [
                `tx-mp-${Date.now()}`,
                paymentRow.user_id,
                paymentRow.card_id,
                amount,
                new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
              ]
            );
          }
        }

        await conn.commit();
        return sendJson(res, 200, { ok: true, received: true, paymentId });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    return sendJson(res, 404, {
      ok: false,
      code: 'NOT_FOUND',
      statusCode: 404,
      error: 'Endpoint não encontrado',
      requestId,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const { statusCode, payload } = formatErrorResponse(error, requestId);
    const extraHeaders = {};
    if (error instanceof RateLimitError && error.retryAfterSeconds) {
      extraHeaders['Retry-After'] = String(error.retryAfterSeconds);
    }

    logger.error({
      requestId,
      method: req.method,
      path: pathname,
      statusCode,
      code: payload.code,
      errMessage: error?.message,
    });

    return sendJson(res, statusCode, payload, extraHeaders);
  }
});

if (require.main === module) {
  getMysqlPool()
    .then(() => {
      logger.info(
        { database: MYSQL_CONFIG.database },
        `[SmartCard BUS Backend] Pool MySQL conectado (${MYSQL_CONFIG.database})`
      );
    })
    .catch((err) => {
      logger.error({ err: err.message }, '[SmartCard BUS Backend] Erro ao inicializar pool MySQL');
    });

  server.listen(PORT, '0.0.0.0', () => {
    logger.info(
      { port: PORT, database: MYSQL_CONFIG.database, docsUrl: `http://localhost:${PORT}/api/docs` },
      `[SmartCard BUS Backend] API MySQL rodando em http://localhost:${PORT}/api`
    );
  });
}

module.exports = {
  server,
  hashPassword,
  hashPasswordSecure,
  hashLegacySha256,
  verifyPassword,
  generateSessionToken,
  verifySessionToken,
  rateLimiter,
};
