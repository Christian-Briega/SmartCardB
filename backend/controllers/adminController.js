/**
 * SmartCard BUS - Controller Administrativo e RBAC
 * Demonstra e aplica controle de acesso baseado em perfis (Admin / Operator vs. Usuário).
 */

const { queryMysql } = require('../db');
const { requireAuth, requireRoles } = require('../middlewares/auth');
const { validateRoleUpdatePayload } = require('../middlewares/validator');
const { NotFoundError } = require('../utils/errors');

async function handleGetCurrentAuthUser(req, res, sendJson) {
  const auth = requireAuth(req);
  const rows = await queryMysql(
    `SELECT id, name, cpf, email, phone, role, kyc_status, is_active, status, created_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [auth.userId]
  );

  if (!rows.length) {
    throw new NotFoundError('Usuário autenticado não localizado no banco de dados.');
  }

  return sendJson(res, 200, {
    ok: true,
    user: {
      id: rows[0].id,
      name: rows[0].name,
      cpf: rows[0].cpf,
      email: rows[0].email,
      phone: rows[0].phone,
      role: rows[0].role || auth.role,
      kycStatus: rows[0].kyc_status || 'verified',
      isActive: Boolean(rows[0].is_active),
      status: rows[0].status || 'ativo',
    },
    rbac: {
      role: auth.role,
      permissions: auth.permissions,
    },
  });
}

async function handleAdminListUsers(req, res, sendJson, parsedUrl) {
  const auth = requireRoles(req, ['admin', 'operator']);
  const limit = Math.min(100, Math.max(1, Number(parsedUrl.searchParams.get('limit') || 50)));
  const offset = Math.max(0, Number(parsedUrl.searchParams.get('offset') || 0));

  const users = await queryMysql(
    `SELECT id, name, cpf, email, phone, role, kyc_status, is_active, status, created_at, updated_at
     FROM users
     ORDER BY created_at DESC
     LIMIT ? OFFSET ?`,
    [limit, offset]
  );

  return sendJson(res, 200, {
    ok: true,
    requestedBy: { userId: auth.userId, role: auth.role },
    pagination: { limit, offset, count: users.length },
    users,
  });
}

async function handleAdminMetrics(req, res, sendJson) {
  const auth = requireRoles(req, ['admin']);

  const [usersAgg, cardsAgg, txAgg, mpAgg] = await Promise.all([
    queryMysql(
      `SELECT COUNT(*) AS total_users,
              SUM(CASE WHEN COALESCE(is_active, 1) = 1 THEN 1 ELSE 0 END) AS active_users
       FROM users`
    ),
    queryMysql(
      `SELECT COUNT(*) AS total_cards,
              COALESCE(SUM(balance), 0) AS total_balance,
              SUM(CASE WHEN is_blocked = 1 THEN 1 ELSE 0 END) AS blocked_cards
       FROM pass_cards`
    ),
    queryMysql(
      `SELECT COUNT(*) AS total_transactions,
              COALESCE(SUM(CASE WHEN type = 'recharge' THEN amount ELSE 0 END), 0) AS total_recharged
       FROM transactions`
    ),
    queryMysql(
      `SELECT COUNT(*) AS total_orders,
              SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_orders
       FROM mercado_pago_payments`
    ),
  ]);

  return sendJson(res, 200, {
    ok: true,
    requestedBy: { userId: auth.userId, role: auth.role },
    metrics: {
      users: usersAgg[0] || { total_users: 0, active_users: 0 },
      cards: cardsAgg[0] || { total_cards: 0, total_balance: 0, blocked_cards: 0 },
      transactions: txAgg[0] || { total_transactions: 0, total_recharged: 0 },
      payments: mpAgg[0] || { total_orders: 0, approved_orders: 0 },
    },
  });
}

async function handleAdminUpdateUserRole(req, res, sendJson, targetUserId, body) {
  const auth = requireRoles(req, ['admin']);
  validateRoleUpdatePayload(body);

  const existing = await queryMysql('SELECT id, email, role FROM users WHERE id = ? LIMIT 1', [
    targetUserId,
  ]);
  if (!existing.length) {
    throw new NotFoundError('Usuário alvo não encontrado.');
  }

  await queryMysql('UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
    body.role,
    targetUserId,
  ]);

  return sendJson(res, 200, {
    ok: true,
    updatedBy: auth.userId,
    user: {
      id: targetUserId,
      email: existing[0].email,
      previousRole: existing[0].role,
      role: body.role,
    },
  });
}

module.exports = {
  handleGetCurrentAuthUser,
  handleAdminListUsers,
  handleAdminMetrics,
  handleAdminUpdateUserRole,
};

