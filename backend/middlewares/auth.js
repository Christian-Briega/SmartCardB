/**
 * SmartCard BUS - Middleware de Autenticação JWT, Isolamento por Dispositivo e RBAC
 */

const { verifySessionToken } = require('../utils/crypto');
const { ROLE_PERMISSIONS } = require('../config/security');
const { queryMysql } = require('../db');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

function getSessionKey(decoded) {
  return decoded.jti ? `session:${decoded.sub}:${decoded.jti}` : `session:${decoded.sub}`;
}

function isUserInactiveRow(row) {
  if (!row) return true;
  return Number(row.is_active) === 0 || String(row.status || '').toLowerCase() === 'inativo';
}

/**
 * Autenticação opcional: se houver Bearer token válido, popula `req.auth`.
 * Se houver Bearer token INVÁLIDO, rejeita com 401.
 */
function optionalAuthenticate(req) {
  const token = extractBearerToken(req);
  if (!token) {
    req.auth = null;
    return null;
  }

  const decoded = verifySessionToken(token);
  if (!decoded) {
    throw new UnauthorizedError('Sessão inválida ou expirada. Faça login novamente.');
  }

  const role = decoded.role || 'commuter';
  req.auth = {
    userId: decoded.sub,
    email: decoded.email || '',
    role,
    jti: decoded.jti || null,
    token,
    permissions: ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.commuter,
    tokenPayload: decoded,
  };
  return req.auth;
}

/**
 * Autenticação obrigatória via Bearer Token JWT (verificação criptográfica + claims RBAC).
 */
function requireAuth(req) {
  const auth = optionalAuthenticate(req);
  if (!auth) {
    throw new UnauthorizedError('Sessão inválida ou expirada. Faça login novamente.');
  }
  return auth;
}

/**
 * Proteção contra IDOR/BOLA: impede acesso a recursos de outro usuário, exceto perfis admin/operator.
 */
function enforceSelfOrPrivileged(req, targetUserId) {
  if (!req.auth) return;
  const privileged = ['admin', 'operator'];
  if (privileged.includes(req.auth.role)) return;

  if (targetUserId && req.auth.userId && String(req.auth.userId) !== String(targetUserId)) {
    throw new ForbiddenError('Acesso negado para este usuário.');
  }
}

/**
 * Autenticação completa por dispositivo: valida JWT, regra anti-IDOR, registro ativo
 * na tabela `user_sessions` (isolamento por dispositivo/jti) e status ativo em `users`.
 */
async function requireDeviceSessionAuth(req, expectedUserId = null) {
  const auth = requireAuth(req);

  if (expectedUserId) {
    enforceSelfOrPrivileged(req, expectedUserId);
  }

  if (auth.jti) {
    const sessionRows = await queryMysql(
      'SELECT user_id FROM user_sessions WHERE session_key = ? LIMIT 1',
      [getSessionKey(auth.tokenPayload)]
    );
    if (!sessionRows.length) {
      throw new UnauthorizedError('Sessão encerrada. Faça login novamente.');
    }
  }

  const userRows = await queryMysql(
    'SELECT id, email, role, is_active, status FROM users WHERE id = ? LIMIT 1',
    [auth.userId]
  );
  if (!userRows.length || isUserInactiveRow(userRows[0])) {
    throw new ForbiddenError('Conta inativa ou não encontrada.');
  }

  const dbRole = userRows[0].role || auth.role;
  req.auth = {
    ...auth,
    email: userRows[0].email,
    role: dbRole,
    permissions: ROLE_PERMISSIONS[dbRole] || ROLE_PERMISSIONS.commuter,
  };

  return req.auth;
}

/**
 * Autorização baseada em papéis (RBAC - Role-Based Access Control).
 */
function requireRoles(req, allowedRoles = []) {
  const auth = requireAuth(req);
  if (allowedRoles.length > 0 && !allowedRoles.includes(auth.role)) {
    throw new ForbiddenError(
      `Acesso negado. Perfil '${auth.role}' não possui permissão para este recurso (requer: ${allowedRoles.join(', ')}).`
    );
  }
  return auth;
}

module.exports = {
  extractBearerToken,
  getSessionKey,
  isUserInactiveRow,
  optionalAuthenticate,
  requireAuth,
  requireDeviceSessionAuth,
  requireRoles,
  enforceSelfOrPrivileged,
};

