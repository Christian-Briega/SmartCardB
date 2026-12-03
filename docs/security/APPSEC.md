# Segurança da Informação (AppSec & OWASP) — SmartCard BUS

Este documento consolida todas as medidas de segurança implementadas no **SmartCard BUS** para atender às boas práticas da **OWASP Top 10 / OWASP API Security** e à **LGPD**.

---

## 1. Autenticação e Controle de Acesso (JWT + RBAC)

- **Tokens Assinados (HMAC-SHA256):** Emitidos em `POST /api/auth/login` e `POST /api/auth/register` (`backend/utils/crypto.js`), contendo `sub` (ID do usuário), `email`, `role`, `jti`, `iat` e `exp`.
- **Verificação em Tempo Constante:** `verifySessionToken()` valida a assinatura com `crypto.timingSafeEqual`, eliminando ataques de temporização (*timing attacks*).
- **RBAC (Role-Based Access Control):** Implementado em `backend/middlewares/auth.js` (`requireAuth`, `requireRoles`) e `backend/config/security.js` (`ROLE_PERMISSIONS`):

| Perfil (`role`) | Permissões | Acesso a `/api/admin/users` | Acesso a `/api/admin/metrics` | Alterar Roles |
| :--- | :--- | :---: | :---: | :---: |
| `commuter` / `student` / `senior` / `corporate` | Gestão dos próprios passes, recargas, transferências e perfil | Negado (`403`) | Negado (`403`) | Negado (`403`) |
| `operator` | Consulta operacional de usuários e suporte | Permitido (`200`) | Negado (`403`) | Negado (`403`) |
| `admin` | Gestão completa, métricas consolidadas e alteração de papéis | Permitido (`200`) | Permitido (`200`) | Permitido (`200`) |

- **Proteção contra IDOR / BOLA (OWASP API1):** `enforceSelfOrPrivileged()` impede que um token de usuário comum consulte ou altere estado/perfil de outro `userId`.
- **Armazenamento Seguro no Cliente:** `expo-secure-store` (Keychain iOS / Keystore Android) + cookies com `SameSite=Strict; Secure` na Web (`src/services/sessionSecurity.ts`).

---

## 2. Criptografia e Proteção de Dados

- **Hash Seguro de Senhas (`scrypt`):** Novas senhas e redefinições usam `crypto.scryptSync` (`N=16384, r=8, p=1, keylen=64`) com **salt criptográfico aleatório de 16 bytes por usuário** (`scrypt$16384$8$1$<salt>$<hash>`), função *memory-hard* recomendada pela OWASP contra ataques de força bruta por GPU/ASIC.
- **Migração Transparente:** Contas criadas anteriormente em formato legado são verificadas em tempo constante e migradas automaticamente para `scrypt` no próximo login bem-sucedido.
- **Tráfego Criptografado (HTTPS / TLS):**
  - Conexões ao banco remoto (TiDB Cloud / MySQL Cloud) exigem **TLS 1.2+** (`backend/db.js`).
  - Produção na Vercel impõe HTTPS nativo e cabeçalho **HSTS** (`Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`) em `vercel.json` e `backend/config/security.js`.
  - Cliente móvel/web valida HTTPS estrito e SSL Pinning em `src/services/secureNetwork.ts`.
- **Logs com Redação (LGPD):** O logger estruturado `pino` (`backend/utils/logger.js`) mascara automaticamente `password`, `newPassword`, `password_hash`, `token`, `authorization`, `cookie` e chaves de API com `[REDACTED]`.

---

## 3. Prevenção contra Vulnerabilidades (OWASP)

| Vulnerabilidade (OWASP) | Controle Implementado | Arquivo(s) |
| :--- | :--- | :--- |
| **SQL Injection (A03)** | 100% das queries usam *Prepared Statements* parametrizados (`?`) via `mysql2/promise` (`pool.execute`). | `backend/db.js`, `backend/server.js`, `backend/controllers/adminController.js` |
| **XSS / Script Injection (A03)** | Sanitização recursiva server-side (`sanitizePayload`) removendo `<script>`, `<style>`, tags HTML, `javascript:` e `on*=` + proteção contra *Prototype Pollution* (`__proto__`, `constructor`) + sanitização client-side + cabeçalho `Content-Security-Policy`. | `backend/middlewares/security.js`, `src/utils/formSecurity.ts` |
| **CSRF (A01/A05)** | Validação de `Origin` em requisições mutáveis (`POST/PUT/PATCH/DELETE`), exigência de header não-simples (`X-Security-Protocol`, `Authorization` ou `X-CSRF-Token` assinado via `GET /api/auth/csrf-token`) e cookies `SameSite=Strict`. | `backend/middlewares/security.js`, `backend/utils/crypto.js`, `src/services/sessionSecurity.ts` |
| **CORS Permissivo (A05)** | Substituição de `*` por **allowlist explícita** (`ALLOWED_ORIGINS` + domínios locais de dev + `*.vercel.app`) com rejeição `403` para origens desconhecidas. | `backend/config/security.js`, `backend/middlewares/security.js` |
| **Força Bruta / DoS (A07)** | Rate Limiter por IP no servidor (`429 Too Many Requests` + header `Retry-After`) com janelas mais rígidas em `/api/auth/*` + Rate Limiter client-side. | `backend/middlewares/security.js`, `src/utils/formSecurity.ts` |
| **Security Misconfiguration (A05)** | Cabeçalhos OWASP (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`, `Cache-Control: no-store`) e supressão de stack traces/SQL em erros `500`. | `backend/config/security.js`, `backend/utils/errors.js`, `vercel.json` |
| **Broken Access Control / IDOR (A01)** | Middleware RBAC (`requireRoles`) + validação de propriedade (`enforceSelfOrPrivileged`) + Row Level Security (RLS) no Supabase. | `backend/middlewares/auth.js`, `backend/database/supabase_schema.sql` |

---

## 4. Gestão de Segredos

- **Zero Credenciais no Código-Fonte:** Nenhuma chave JWT, senha de banco ou token de API é hardcoded no repositório.
- **Carregamento via Variáveis de Ambiente:** `backend/config/env.js` carrega `.env` localmente; em `NODE_ENV=production`, a ausência ou uso de placeholder em `JWT_SECRET` interrompe a inicialização por segurança (*fail-closed*).
- **Proteção no Git:** `.gitignore` bloqueia `.env` e `.env.*`, permitindo explicitamente apenas `!.env.example` (contendo placeholders seguros e instruções de geração de chaves).
