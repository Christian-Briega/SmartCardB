import http from 'http';
import { AddressInfo } from 'net';

const mockQueryMysql = jest.fn();
const mockGetMysqlPool = jest.fn();

jest.mock('../backend/db', () => ({
  MYSQL_CONFIG: {
    host: '127.0.0.1',
    port: 3306,
    database: 'smartcard_bus_test',
  },
  queryMysql: (...args: any[]) => mockQueryMysql(...args),
  getMysqlPool: () => mockGetMysqlPool(),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  server,
  hashPassword,
  hashPasswordSecure,
  hashLegacySha256,
  verifyPassword,
  generateSessionToken,
  verifySessionToken,
  rateLimiter,
} = require('../backend/server');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sanitizePayload } = require('../backend/middlewares/security');

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: any;
  rawBody: string;
}

function requestServer(
  port: number,
  method: string,
  path: string,
  options: { headers?: Record<string, string>; body?: any; rawBody?: string } = {}
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const payload =
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined;

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...(options.headers || {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: any = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {
            // HTML ou texto puro
          }
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: parsed,
            rawBody: raw,
          });
        });
      }
    );

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Backend REST API - Segurança (AppSec/OWASP), Isolamento de Sessão, RBAC, Validação e OpenAPI', () => {
  let port: number;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  beforeEach(() => {
    mockQueryMysql.mockReset();
    mockGetMysqlPool.mockReset();
    rateLimiter.reset();
  });

  describe('1. Criptografia de Senhas (scrypt) e JWT com RBAC', () => {
    it('deve gerar hash scrypt com salt único por senha em hashPassword e hashPasswordSecure', () => {
      const hBase1 = hashPassword('SenhaForte@2026');
      const hBase2 = hashPassword('SenhaForte@2026');
      expect(hBase1.startsWith('scrypt$')).toBe(true);
      expect(hBase1).not.toBe(hBase2);
      expect(verifyPassword('SenhaForte@2026', hBase1)).toEqual({ valid: true, needsRehash: false });
      expect(verifyPassword('SenhaErrada', hBase1)).toEqual({ valid: false, needsRehash: false });

      const h1 = hashPasswordSecure('SenhaForte@2026');
      const h2 = hashPasswordSecure('SenhaForte@2026');
      expect(h1.startsWith('scrypt$')).toBe(true);
      expect(h1).not.toBe(h2);
      expect(verifyPassword('SenhaForte@2026', h1)).toEqual({ valid: true, needsRehash: false });
      expect(verifyPassword('SenhaErrada', h1)).toEqual({ valid: false, needsRehash: false });
    });

    it('deve validar hash legado SHA-256 sinalizando migração automática (needsRehash)', () => {
      const legacy = hashLegacySha256('SenhaAntiga123');
      expect(verifyPassword('SenhaAntiga123', legacy)).toEqual({ valid: true, needsRehash: true });
      expect(verifyPassword('Incorreta', legacy)).toEqual({ valid: false, needsRehash: false });
    });

    it('deve emitir e verificar token JWT contendo perfil RBAC e jti único', () => {
      const token = generateSessionToken('usr_admin_1', 'admin@smartcardbus.com.br', 'admin');
      const decoded = verifySessionToken(token);
      expect(decoded).not.toBeNull();
      expect(decoded.sub).toBe('usr_admin_1');
      expect(decoded.role).toBe('admin');
      expect(decoded.jti).toBeDefined();
      expect(verifySessionToken(`${token}tampered`)).toBeNull();
    });
  });

  describe('2. Health, Swagger/OpenAPI e Cabeçalhos OWASP', () => {
    it('deve retornar 200 em /api/health com cabeçalhos de segurança OWASP', async () => {
      mockQueryMysql.mockResolvedValueOnce([{ ok: 1 }]);
      const res = await requestServer(port, 'GET', '/api/health');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('online');
      expect(res.body.security.passwordHashing).toBe('scrypt');
      expect(res.body.security.sessionIsolation).toBe('per-device-jti');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['strict-transport-security']).toContain('max-age=');
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('deve servir especificação OpenAPI 3.0.3 em /api/docs/openapi.json e Swagger UI em /api/docs', async () => {
      const jsonRes = await requestServer(port, 'GET', '/api/docs/openapi.json');
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.body.openapi).toBe('3.0.3');
      expect(jsonRes.body.paths['/api/auth/login']).toBeDefined();
      expect(jsonRes.body.paths['/api/admin/metrics']).toBeDefined();

      const uiRes = await requestServer(port, 'GET', '/api/docs');
      expect(uiRes.status).toBe(200);
      expect(uiRes.rawBody).toContain('SwaggerUIBundle');
    });
  });

  describe('3. Proteções OWASP (CORS, CSRF, XSS e Rate Limit)', () => {
    it('deve permitir origem autorizada no CORS e bloquear origem maliciosa com 403', async () => {
      mockQueryMysql.mockResolvedValueOnce([{ ok: 1 }]);
      const okRes = await requestServer(port, 'GET', '/api/health', {
        headers: { Origin: 'http://localhost:8081' },
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers['access-control-allow-origin']).toBe('http://localhost:8081');

      const blockedRes = await requestServer(port, 'GET', '/api/health', {
        headers: { Origin: 'https://evil-attacker.example' },
      });
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.code).toBe('FORBIDDEN');
    });

    it('deve bloquear POST de navegador sem proteção anti-CSRF e aceitar com X-CSRF-Token válido', async () => {
      const blocked = await requestServer(port, 'POST', '/api/auth/logout', {
        headers: { Origin: 'http://localhost:8081' },
      });
      expect(blocked.status).toBe(403);
      expect(blocked.body.error).toContain('anti-CSRF');

      const csrfRes = await requestServer(port, 'GET', '/api/auth/csrf-token');
      expect(csrfRes.status).toBe(200);
      expect(csrfRes.body.csrfToken).toBeDefined();

      const allowed = await requestServer(port, 'POST', '/api/auth/logout', {
        headers: {
          Origin: 'http://localhost:8081',
          'X-CSRF-Token': csrfRes.body.csrfToken,
        },
      });
      expect(allowed.status).toBe(200);
    });

    it('deve sanitizar payload contra XSS e Prototype Pollution no servidor', () => {
      const dirty = JSON.parse(
        '{"name":"<script>alert(1)</script><b>Maria</b>","__proto__":{"polluted":true},"note":"javascript:void(0)"}'
      );
      const clean = sanitizePayload(dirty);
      expect(clean.name).toBe('Maria');
      expect(clean.note).toBe('void(0)');
      expect(({} as any).polluted).toBeUndefined();
    });

    it('deve aplicar Rate Limiting (429) contra força bruta em /api/auth/login', async () => {
      for (let i = 0; i < 20; i++) {
        await requestServer(port, 'POST', '/api/auth/login', {
          body: { identifier: '', password: '' },
        });
      }
      const limited = await requestServer(port, 'POST', '/api/auth/login', {
        body: { identifier: 'user@test.com', password: '123' },
      });
      expect(limited.status).toBe(429);
      expect(limited.body.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(limited.headers['retry-after']).toBeDefined();
    });
  });

  describe('4. Validação de Entrada, Isolamento de Sessão e Tratamento Global de Erros', () => {
    it('deve exigir sessão Bearer ativa em rotas protegidas e rejeitar sessão encerrada com 401', async () => {
      const unauth = await requestServer(port, 'POST', '/api/cards/card-1/recharge', {
        body: { amount: 20 },
      });
      expect(unauth.status).toBe(401);
      expect(unauth.body.code).toBe('UNAUTHORIZED');

      const userToken = generateSessionToken('usr_1', 'user@scb.com', 'commuter');
      mockQueryMysql.mockResolvedValueOnce([]); // jti não encontrado em user_sessions
      const revoked = await requestServer(port, 'POST', '/api/cards/card-1/recharge', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: { amount: 20 },
      });
      expect(revoked.status).toBe(401);
    });

    it('deve rejeitar cadastro inválido e recarga negativa com 400 VALIDATION_ERROR', async () => {
      const regRes = await requestServer(port, 'POST', '/api/auth/register', {
        body: { name: 'Jo', cpf: '111', email: 'email-invalido', phone: '123', password: '123' },
      });
      expect(regRes.status).toBe(400);
      expect(regRes.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(regRes.body.details)).toBe(true);

      const userToken = generateSessionToken('usr_1', 'user@scb.com', 'commuter');
      mockQueryMysql
        .mockResolvedValueOnce([{ user_id: 'usr_1' }])
        .mockResolvedValueOnce([
          { id: 'usr_1', email: 'user@scb.com', role: 'commuter', is_active: 1, status: 'ativo' },
        ]);

      const recRes = await requestServer(port, 'POST', '/api/cards/card-1/recharge', {
        headers: { Authorization: `Bearer ${userToken}` },
        body: { userId: 'usr_1', amount: -20 },
      });
      expect(recRes.status).toBe(400);
      expect(recRes.body.code).toBe('VALIDATION_ERROR');
    });

    it('deve retornar 400 para JSON malformado, 404 padronizado e ocultar detalhes SQL em 500', async () => {
      const badJson = await requestServer(port, 'POST', '/api/auth/login', {
        rawBody: '{json-quebrado',
      });
      expect(badJson.status).toBe(400);
      expect(badJson.body.code).toBe('VALIDATION_ERROR');

      const notFound = await requestServer(port, 'GET', '/api/endpoint-desconhecido');
      expect(notFound.status).toBe(404);
      expect(notFound.body.code).toBe('NOT_FOUND');

      mockQueryMysql.mockRejectedValueOnce(new Error('ER_ACCESS_DENIED_ERROR: secret_db_host'));
      const serverErr = await requestServer(port, 'GET', '/api/health');
      expect(serverErr.status).toBe(500);
      expect(serverErr.body.code).toBe('INTERNAL_SERVER_ERROR');
      expect(serverErr.body.error).not.toContain('secret_db_host');
    });
  });

  describe('5. Controle de Acesso RBAC (Admin vs. Operator vs. Usuário) e Anti-IDOR', () => {
    it('deve exigir token Bearer em /api/auth/me e retornar permissões RBAC', async () => {
      const unauth = await requestServer(port, 'GET', '/api/auth/me');
      expect(unauth.status).toBe(401);

      const userToken = generateSessionToken('usr_10', 'passageiro@smartcardbus.com.br', 'commuter');
      mockQueryMysql.mockResolvedValueOnce([
        {
          id: 'usr_10',
          name: 'Passageiro Teste',
          cpf: '529.982.247-25',
          email: 'passageiro@smartcardbus.com.br',
          phone: '(11) 99999-1111',
          role: 'commuter',
          kyc_status: 'verified',
          is_active: 1,
          status: 'ativo',
        },
      ]);

      const meRes = await requestServer(port, 'GET', '/api/auth/me', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(meRes.status).toBe(200);
      expect(meRes.body.rbac.role).toBe('commuter');
      expect(meRes.body.rbac.permissions).toContain('cards:recharge');
    });

    it('deve bloquear usuário comum em rotas admin (403) e liberar apenas perfis autorizados', async () => {
      const commuterToken = generateSessionToken('usr_10', 'user@scb.com', 'commuter');
      const operatorToken = generateSessionToken('usr_20', 'op@scb.com', 'operator');
      const adminToken = generateSessionToken('usr_99', 'admin@scb.com', 'admin');

      const commuterBlocked = await requestServer(port, 'GET', '/api/admin/metrics', {
        headers: { Authorization: `Bearer ${commuterToken}` },
      });
      expect(commuterBlocked.status).toBe(403);

      const operatorBlockedMetrics = await requestServer(port, 'GET', '/api/admin/metrics', {
        headers: { Authorization: `Bearer ${operatorToken}` },
      });
      expect(operatorBlockedMetrics.status).toBe(403);

      mockQueryMysql.mockResolvedValueOnce([{ id: 'usr_10', name: 'Passageiro', role: 'commuter' }]);
      const operatorUsersOk = await requestServer(port, 'GET', '/api/admin/users', {
        headers: { Authorization: `Bearer ${operatorToken}` },
      });
      expect(operatorUsersOk.status).toBe(200);
      expect(operatorUsersOk.body.users.length).toBe(1);

      mockQueryMysql
        .mockResolvedValueOnce([{ total_users: 12, active_users: 11 }])
        .mockResolvedValueOnce([{ total_cards: 18, total_balance: 540.5, blocked_cards: 1 }])
        .mockResolvedValueOnce([{ total_transactions: 95, total_recharged: 1250 }])
        .mockResolvedValueOnce([{ total_orders: 30, approved_orders: 28 }]);

      const adminMetricsOk = await requestServer(port, 'GET', '/api/admin/metrics', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(adminMetricsOk.status).toBe(200);
      expect(adminMetricsOk.body.metrics.users.total_users).toBe(12);
    });

    it('deve impedir IDOR quando passageiro tenta acessar estado de outro usuário', async () => {
      const commuterToken = generateSessionToken('usr_10', 'user@scb.com', 'commuter');
      const idorAttempt = await requestServer(port, 'GET', '/api/users/usr_outro/state', {
        headers: { Authorization: `Bearer ${commuterToken}` },
      });
      expect(idorAttempt.status).toBe(403);
      expect(idorAttempt.body.code).toBe('FORBIDDEN');
    });
  });

  describe('6. Assistente Virtual com IA Online e Contexto da Carteira', () => {
    it('deve rejeitar mensagem vazia em /api/assistant/chat com 400 VALIDATION_ERROR', async () => {
      const res = await requestServer(port, 'POST', '/api/assistant/chat', {
        body: { message: '   ' },
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('deve responder com contexto real da carteira via /api/assistant/chat', async () => {
      const prevDisable = process.env.DISABLE_PUBLIC_AI;
      process.env.DISABLE_PUBLIC_AI = 'true';
      try {
        const res = await requestServer(port, 'POST', '/api/assistant/chat', {
          body: {
            message: 'Qual é meu saldo atual e quantas viagens tenho?',
            appContext: {
              firstName: 'Rafael',
              cards: [
                {
                  title: 'Passe Escolar',
                  type: 'estudante',
                  balance: 22.0,
                  ridesCount: 10,
                  fare: 2.2,
                  isBlocked: false,
                  isSelected: true,
                },
              ],
            },
          },
        });
        expect(res.status).toBe(200);
        expect(res.body.ok).toBe(true);
        expect(res.body.reply).toContain('Rafael');
        expect(res.body.reply).toContain('Passe Escolar');
        expect(res.body.reply).toContain('22,00');
      } finally {
        if (prevDisable === undefined) delete process.env.DISABLE_PUBLIC_AI;
        else process.env.DISABLE_PUBLIC_AI = prevDisable;
      }
    });
  });
});

