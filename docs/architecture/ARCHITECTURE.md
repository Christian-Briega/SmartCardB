# Arquitetura de Software e Padrões de Projeto — SmartCard BUS

## 1. Visão Geral da Arquitetura

O **SmartCard BUS** adota uma **Arquitetura em Camadas (Layered Architecture) + REST API Serverless-Ready**, separando claramente interface do usuário, estado global, serviços de integração, middlewares de segurança, controladores de negócio e persistência relacional.

```mermaid
flowchart TB
    subgraph Client["Frontend Multiplataforma (React Native + Expo Web)"]
        UI["Screens & Components (src/screens, src/components)"]
        CTX["State Management (src/context/AppContext.tsx)"]
        SVC["Client Services (mysqlApiService, mercadoPagoService, secureStorage, cryptoService)"]
        VAL_FE["Client Guards (formSecurity, isValidCpf, inputMasks)"]
    end

    subgraph Edge["Deploy / Edge (Vercel ou Node HTTP)"]
        VERCEL["api/index.js (Serverless Bridge) / backend/server.js"]
    end

    subgraph Backend["Backend REST API em Camadas (backend/)"]
        CFG["Config Layer (config/env.js, config/security.js)"]
        MW["Middleware Layer (middlewares/security.js, auth.js, validator.js)"]
        CTRL["Controller & Routes Layer (controllers/adminController.js, routes/docsRoutes.js, server.js)"]
        UTIL["Core Utils (utils/crypto.js, utils/errors.js, utils/logger.js)"]
        DAL["Data Access Layer (backend/db.js - MySQL2 Pool + Prepared Statements)"]
    end

    subgraph Data["Persistência e Serviços Externos"]
        MYSQL[("MySQL 8 / TiDB Cloud (smartcard_bus)")]
        SUPA[("Supabase PostgreSQL (Opcional / RLS)")]
        MP["Gateway Mercado Pago (Pix / Cartão / Webhook)"]
    end

    UI --> CTX
    CTX --> SVC
    UI --> VAL_FE
    SVC -->|HTTPS + Bearer JWT + X-Security-Protocol| VERCEL
    VERCEL --> MW
    CFG --> MW
    CFG --> UTIL
    MW --> CTRL
    CTRL --> UTIL
    CTRL --> DAL
    DAL -->|TLS 1.2 + Prepared Statements| MYSQL
    SVC -.->|PostgREST + RLS| SUPA
    CTRL -->|Server-side Proxy| MP
```

---

## 2. Organização de Pastas e Separação de Responsabilidades

```text
smartcardbusrepositorio-main/
├── api/
│   └── index.js                      # Entrypoint Serverless da Vercel (/api/*)
├── backend/
│   ├── config/
│   │   ├── env.js                    # Loader nativo de variáveis .env
│   │   └── security.js               # Segredos, CORS allowlist, headers OWASP, matriz RBAC
│   ├── controllers/
│   │   └── adminController.js        # Controladores protegidos por RBAC (Admin/Operator)
│   ├── database/
│   │   ├── schema.sql                # DDL MySQL 8.0+ (11 tabelas + FKs + índices)
│   │   └── supabase_schema.sql       # DDL PostgreSQL/Supabase com RLS
│   ├── middlewares/
│   │   ├── auth.js                   # Autenticação JWT Bearer, RBAC e proteção anti-IDOR
│   │   ├── security.js               # CORS estrito, sanitização XSS, Anti-CSRF e Rate Limiter
│   │   └── validator.js              # Validação de entrada no servidor (Input Validation)
│   ├── routes/
│   │   └── docsRoutes.js             # Swagger UI (/api/docs) e OpenAPI JSON
│   ├── utils/
│   │   ├── crypto.js                 # scrypt (KDF), timingSafeEqual, HMAC-SHA256 JWT e CSRF
│   │   ├── errors.js                 # Hierarquia AppError e padronização de respostas HTTP
│   │   └── logger.js                 # Logger JSON estruturado (Pino) com redação LGPD
│   ├── db.js                         # Pool Singleton MySQL2 + TLS + migrações bootstrap
│   └── server.js                     # Orquestrador HTTP REST + pipeline global de middlewares
├── docs/
│   ├── api/                          # OpenAPI 3.0.3, coleção Postman e tabela de endpoints
│   ├── architecture/                 # Arquitetura, padrões de projeto e diagramas UML
│   ├── database/                     # MER / DER e regras de integridade
│   ├── deploy/                       # Guia de implantação em produção (Vercel + Cloud DB)
│   ├── pitch/                        # Apresentação final (slides HTML + roteiro)
│   ├── security/                     # Documentação AppSec e matriz OWASP
│   └── tests/                        # Evidências e relatório de execução Jest
├── src/
│   ├── components/                   # Componentes reutilizáveis (modais, cards, skeleton)
│   ├── context/                      # Context API (estado global reativo)
│   ├── database/                     # Bridge local + cliente Supabase
│   ├── screens/                      # Telas completas (Mobile, Tablet e Desktop)
│   ├── services/                     # Camada de serviços HTTP, Crypto, Storage e Pagamento
│   ├── theme/                        # Paleta de cores e modo claro/escuro
│   ├── types/                        # Contratos TypeScript de domínio
│   └── utils/                        # Funções puras (CPF, máscaras, sanitização, recarga)
└── __tests__/                        # Suítes automatizadas Jest (unitários + API/segurança)
```

---

## 3. Padrões de Projeto Aplicados

| Padrão de Projeto | Camada | Onde é Aplicado | Benefício |
| :--- | :--- | :--- | :--- |
| **Layered Architecture / MVC REST** | Backend | `config/`, `middlewares/`, `controllers/`, `routes/`, `utils/`, `db.js` | Separação clara entre transporte HTTP, regras de segurança, domínio e banco. |
| **Chain of Responsibility (Pipeline de Middlewares)** | Backend | `docsRoutes` → `enforceOriginAndCsrf` → `rateLimiter` → `optionalAuthenticate` → `validator` → `controller` | Garante que toda requisição passe pelas mesmas barreiras de segurança antes de tocar o banco. |
| **Singleton** | Backend | `getMysqlPool()` em `backend/db.js` e `rateLimiter` | Evita abertura excessiva de conexões TCP/TLS ao MySQL (crítico em ambiente Serverless). |
| **Factory / Standardized Error Hierarchy** | Backend | `AppError` (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `RateLimitError`) | Tratamento global uniforme de exceções sem vazamento de detalhes internos. |
| **Adapter / Service Facade** | Frontend | `mysqlApiService.ts`, `mercadoPagoService.ts`, `secureStorage.ts` | Isola telas React de detalhes de HTTP, fallback multi-host, Keychain e gateway externo. |
| **Observer / Provider (Context API)** | Frontend | `src/context/AppContext.tsx` | Sincronização reativa de usuário, cartões, saldo e notificações em toda a árvore de UI. |
| **Strategy / Dual-Hash Migration** | Segurança | `verifyPassword()` em `backend/utils/crypto.js` | Verifica hashes `scrypt` modernos e migra contas legadas de forma transparente no login. |
| **Serverless Bridge** | Infraestrutura | `api/index.js` + `vercel.json` | Permite executar exatamente a mesma API tanto localmente (`npm run backend`) quanto como Serverless Function na Vercel. |
