/**
 * SmartCard BUS - Validação de Entrada no Servidor (Input Validation)
 * Valida tipos, formatos e limites de negócio antes de executar queries SQL.
 */

const { ValidationError } = require('../utils/errors');
const { VALID_ROLES } = require('../config/security');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateRegisterPayload(body) {
  const errors = [];
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const cpfDigits = String(body.cpf || '').replace(/\D/g, '');
  const phoneDigits = String(body.phone || '').replace(/\D/g, '');
  const password = String(body.password || '');

  if (name.length < 3) {
    errors.push({ field: 'name', message: 'Nome completo deve ter pelo menos 3 caracteres.' });
  }
  if (!EMAIL_REGEX.test(email)) {
    errors.push({ field: 'email', message: 'Informe um endereço de e-mail válido.' });
  }
  if (cpfDigits.length !== 11 || /^(\d)\1{10}$/.test(cpfDigits)) {
    errors.push({ field: 'cpf', message: 'Informe um CPF válido com 11 dígitos.' });
  }
  if (phoneDigits && (phoneDigits.length < 10 || phoneDigits.length > 13)) {
    errors.push({ field: 'phone', message: 'Informe um telefone/WhatsApp válido com DDD.' });
  }
  if (password.length < 6) {
    errors.push({ field: 'password', message: 'A senha deve conter pelo menos 6 caracteres.' });
  }

  if (errors.length > 0) {
    throw new ValidationError(errors[0].message, errors);
  }
}

function validateLoginPayload(body) {
  const errors = [];
  const identifier = String(body.identifier || '').trim();
  const password = String(body.password || '');

  if (!identifier) {
    errors.push({ field: 'identifier', message: 'Informe seu CPF ou e-mail.' });
  }
  if (!password) {
    errors.push({ field: 'password', message: 'Informe sua senha.' });
  }

  if (errors.length > 0) {
    throw new ValidationError(errors[0].message, errors);
  }
}

function validateResetPasswordPayload(body) {
  const errors = [];
  if (!String(body.identifier || '').trim()) {
    errors.push({ field: 'identifier', message: 'Informe CPF ou e-mail para redefinição.' });
  }
  if (String(body.newPassword || '').length < 6) {
    errors.push({
      field: 'newPassword',
      message: 'A nova senha deve conter pelo menos 6 caracteres.',
    });
  }
  if (errors.length > 0) {
    throw new ValidationError(errors[0].message, errors);
  }
}

function validateAmount(rawAmount, fieldName = 'amount', { min = 0.01, max = 5000 } = {}) {
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount < min || amount > max) {
    throw new ValidationError(
      `Valor inválido. O valor deve estar entre R$ ${min.toFixed(2)} e R$ ${max.toFixed(2)}.`,
      [{ field: fieldName, message: `Deve estar entre ${min} e ${max}.` }]
    );
  }
  return amount;
}

function validateRechargePayload(body) {
  validateAmount(body.amount, 'amount', { min: 1, max: 5000 });
}

function validateTransferPayload(body) {
  validateAmount(body.amount, 'amount', { min: 1, max: 5000 });
  if (!String(body.targetInfo || '').trim()) {
    throw new ValidationError('Informe o destino da transferência (passe, CPF ou telefone).', [
      { field: 'targetInfo', message: 'Destino obrigatório.' },
    ]);
  }
}

function validateCreditRequestPayload(body) {
  const allowedTypes = ['balance_loan', 'credit_reserve'];
  if (!allowedTypes.includes(body.requestType)) {
    throw new ValidationError('Tipo de solicitação de crédito inválido.', [
      { field: 'requestType', message: `Valores permitidos: ${allowedTypes.join(', ')}` },
    ]);
  }
  validateAmount(body.amount, 'amount', { min: 1, max: 500 });
}

function validateRoleUpdatePayload(body) {
  if (!VALID_ROLES.includes(body.role)) {
    throw new ValidationError(
      `Perfil RBAC inválido. Papéis permitidos: ${VALID_ROLES.join(', ')}.`,
      [{ field: 'role', message: `Valores permitidos: ${VALID_ROLES.join(', ')}` }]
    );
  }
}

module.exports = {
  validateRegisterPayload,
  validateLoginPayload,
  validateResetPasswordPayload,
  validateAmount,
  validateRechargePayload,
  validateTransferPayload,
  validateCreditRequestPayload,
  validateRoleUpdatePayload,
};

