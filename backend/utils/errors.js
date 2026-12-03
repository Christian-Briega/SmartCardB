/**
 * SmartCard BUS - Hierarquia de Exceções e Respostas Padronizadas de Erro
 * Garante formato JSON consistente sem vazamento de stack traces ou detalhes SQL em produção.
 */

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message = 'Dados de entrada inválidos.', details = null) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Autenticação obrigatória ou token inválido.') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Você não tem permissão para acessar este recurso.') {
    super(message, 403, 'FORBIDDEN');
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Recurso não encontrado.') {
    super(message, 404, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Conflito de unicidade de registro.', details = null) {
    super(message, 409, 'CONFLICT', details);
  }
}

class RateLimitError extends AppError {
  constructor(message = 'Muitas requisições. Tente novamente em instantes.', retryAfterSeconds = 60) {
    super(message, 429, 'RATE_LIMIT_EXCEEDED', { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function formatErrorResponse(error, requestId = null) {
  const isOperational = error instanceof AppError && error.isOperational;
  const statusCode = isOperational ? error.statusCode : 500;
  const code = isOperational ? error.code : 'INTERNAL_SERVER_ERROR';

  // Nunca expõe detalhes internos de SQL ou infraestrutura em erros 500
  const message = isOperational
    ? error.message
    : 'Erro interno no servidor. Tente novamente mais tarde.';

  const payload = {
    ok: false,
    error: message,
    code,
    statusCode,
    timestamp: new Date().toISOString(),
  };

  if (requestId) {
    payload.requestId = requestId;
  }

  if (isOperational && error.details) {
    payload.details = error.details;
  }

  return { statusCode, payload };
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  formatErrorResponse,
};

