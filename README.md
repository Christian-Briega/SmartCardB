# SmartCard BUS — Plataforma de Bilhetagem Digital e Mobilidade Urbana

O **SmartCard BUS** é uma aplicação full-stack multiplataforma (**React Native / Expo Web + Node.js REST API + MySQL / Supabase**) voltada para gestão digital de passes de transporte urbano, recargas via **Mercado Pago (Pix / Cartão)**, transferências instantâneas de saldo, recarga automática, Plano Família e segurança de nível bancário (OWASP / RBAC).

---

## Sumário

1. [Funcionalidades Principais](#funcionalidades-principais)
2. [Arquitetura do Sistema](#arquitetura-do-sistema)
3. [Tecnologias Utilizadas](#tecnologias-utilizadas)
4. [Estrutura de Diretórios](#estrutura-de-diretórios)
5. [Pré-requisitos e Passo a Passo de Instalação](#pré-requisitos-e-passo-a-passo-de-instalação)
6. [Documentação Técnica e Modelagem](#documentação-técnica-e-modelagem)
7. [Segurança da Informação (AppSec)](#segurança-da-informação-appsec)
8. [Testes Automatizados e Evidências](#testes-automatizados-e-evidências)
9. [Deploy em Produção](#deploy-em-produção)
10. [Padrão de Commits Semânticos (Git)](#padrão-de-commits-semânticos-git)

---

## Funcionalidades Principais

- **Passes Digitais Multi-categoria:** Comum, Estudante (com renovação de comprovante e cota mensal), Universitário, Vale-Transporte, Idoso, PcD e Especial.
- **Recarga e Pagamentos (Mercado Pago):** Geração de cobrança **Pix Copia e Cola + QR Code**, pagamento com cartão / Checkout Pro e liquidação automática via **Webhook**.
- **Transferência Transacional (ACID):** Envio de saldo entre passes próprios ou para outro passageiro (CPF/telefone) com transação MySQL (`COMMIT/ROLLBACK`).
- **Serviços de Mobilidade:** Recarga Automática configurável por saldo mínimo, Plano Família Integrado, Empréstimo Emergencial de Saldo e Reserva de Crédito.
- **Segurança Bancária (AppSec):** Hash de senhas `scrypt` com salt aleatório, tokens JWT HMAC-SHA256, controle de acesso **RBAC** (`admin`, `operator`, `commuter`, `student`), proteção anti-XSS, anti-CSRF, CORS restritivo e Rate Limiting.
- **Interface Responsiva:** Layout adaptativo para **Mobile, Tablet e Desktop** com tema claro/escuro, Glassmorphism e Skeleton Loading.

---

## Arquitetura do Sistema

```mermaid
flowchart LR
    A["App Mobile / Web (React Native + Expo)"] -->|HTTPS + Bearer JWT| B["Backend REST API (Node.js / Vercel Serverless)"]
    B --> C["Middlewares OWASP (CORS, CSRF, XSS, Rate Limit, RBAC)"]
    C --> D["Controllers & Services"]
    D -->|TLS 1.2 + Prepared Statements| E[("MySQL 8 / TiDB Cloud")]
    D -.->|PostgREST + RLS| F[("Supabase PostgreSQL")]
    D --> G["Mercado Pago API (Pix / Webhook)"]
```

Para mais detalhes sobre camadas e padrões de projeto, consulte [docs/architecture/ARCHITECTURE.md](./docs/architecture/ARCHITECTURE.md).

---

## Tecnologias Utilizadas

| Camada | Tecnologias |
| :--- | :--- |
| **Frontend** | React 19, React Native 0.88, Expo 58, TypeScript, `expo-blur`, `expo-linear-gradient`, `expo-secure-store`, `expo-crypto` |
| **Backend API** | Node.js HTTP Server (Serverless-ready para Vercel), `pino` (logs estruturados), OpenAPI 3.0.3 / Swagger UI |
| **Banco de Dados** | MySQL 8+ (`mysql2/promise` com Prepared Statements) e esquema alternativo PostgreSQL/Supabase com RLS |
| **Pagamentos** | API Oficial Mercado Pago (Pix EMV, QR Code, Cartão e Webhook) |
| **Testes e Qualidade** | Jest 30, `ts-jest`, React Native Testing Library, coleção Postman/Insomnia |

---

## Estrutura de Diretórios

```text
.
├── api/                         # Entrypoint Serverless da Vercel (/api/*)
├── assets/                      # Ícones, logo e splash screen
├── backend/
│   ├── config/                  # Loader .env e configurações de segurança (CORS, headers, RBAC)
│   ├── controllers/             # Controladores protegidos por RBAC (Admin/Operator)
│   ├── database/                # Scripts DDL (MySQL schema.sql e Supabase supabase_schema.sql)
│   ├── middlewares/             # Auth JWT/RBAC, Segurança OWASP e Validação de Entrada
│   ├── routes/                  # Documentação Swagger UI (/api/docs)
│   ├── utils/                   # Criptografia (scrypt/JWT), Erros padronizados e Logger (Pino)
│   ├── db.js                    # Pool Singleton MySQL2 com TLS e migrações automáticas
│   └── server.js                # Servidor REST principal
├── docs/
│   ├── api/                     # OpenAPI 3.0.3, Postman Collection e referência de rotas
│   ├── architecture/            # Arquitetura em camadas e Diagramas UML
│   ├── database/                # MER / DER e matriz de cardinalidades
│   ├── deploy/                  # Guia de deploy (Vercel + Banco em Nuvem)
│   ├── pitch/                   # Slides HTML interativos e roteiro do Pitch Final
│   ├── security/                # Documentação AppSec e matriz OWASP
│   └── tests/                   # Relatório e evidências dos testes automatizados
├── src/                         # Código-fonte Frontend (screens, components, context, services, utils)
├── __tests__/                   # Suítes de testes unitários e integração da API
├── .env.example                 # Modelo de variáveis de ambiente (sem segredos reais)
├── vercel.json                  # Configuração de build, rewrites e headers de segurança
└── package.json                 # Dependências e scripts NPM
```

---

## Pré-requisitos e Passo a Passo de Instalação

### Pré-requisitos
- **Node.js 20+** e **npm 10+**
- **MySQL 8.0+** (ex: XAMPP, MySQL Server local ou TiDB Cloud)

### 1. Clonar e instalar dependências
```bash
git clone <URL_DO_SEU_REPOSITORIO>
cd smartcardbusrepositorio-main
npm install
```

### 2. Configurar variáveis de ambiente
Copie o arquivo de exemplo e ajuste as credenciais locais:
```bash
cp .env.example .env
```
No Windows (PowerShell):
```powershell
Copy-Item .env.example .env
```
Edite `.env` preenchendo `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD` e gere um `JWT_SECRET` forte:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 3. Preparar o banco de dados MySQL
O backend executa o bootstrap de `backend/database/schema.sql` automaticamente em ambiente local ao iniciar. Se preferir importar manualmente:
```bash
mysql -u root -p < backend/database/schema.sql
```

### 4. Iniciar o Backend REST API
```bash
npm run backend
```
- API disponível em: `http://localhost:3001/api`
- Health Check: `http://localhost:3001/api/health`
- **Swagger UI Interativo:** `http://localhost:3001/api/docs`

### 5. Iniciar o Frontend (Web ou Mobile)
Em outro terminal:
```bash
# Versão Web
npm run web

# Ou Expo Dev Server (Android / iOS via Expo Go)
npm start
```

---

## Documentação Técnica e Modelagem

- **MER / DER (Modelo Conceitual e Cardinalidades):** [docs/database/MER_DER.md](./docs/database/MER_DER.md)
- **Diagramas UML (Casos de Uso, Classes e Sequência):** [docs/architecture/UML_DIAGRAMS.md](./docs/architecture/UML_DIAGRAMS.md)
- **Arquitetura e Padrões de Projeto:** [docs/architecture/ARCHITECTURE.md](./docs/architecture/ARCHITECTURE.md)
- **Documentação de Endpoints (API):** [docs/api/ENDPOINTS.md](./docs/api/ENDPOINTS.md)
- **Especificação OpenAPI 3.0.3 (Swagger):** [docs/api/openapi.json](./docs/api/openapi.json)
- **Coleção Postman / Insomnia:** [docs/api/SmartCardBUS.postman_collection.json](./docs/api/SmartCardBUS.postman_collection.json)
- **Segurança da Informação (AppSec / OWASP):** [docs/security/APPSEC.md](./docs/security/APPSEC.md)
- **Evidências de Testes Automatizados:** [docs/tests/TEST_EVIDENCE.md](./docs/tests/TEST_EVIDENCE.md)
- **Guia de Deploy (Vercel + Banco Cloud):** [docs/deploy/DEPLOY_GUIDE.md](./docs/deploy/DEPLOY_GUIDE.md)
- **Pitch Final (Slides e Roteiro):** [docs/pitch/PITCH_DECK.md](./docs/pitch/PITCH_DECK.md) | [docs/pitch/pitch-slides.html](./docs/pitch/pitch-slides.html)

---

## Segurança da Informação (AppSec)

- **Autenticação & RBAC:** Tokens JWT HMAC-SHA256 verificados em tempo constante (`timingSafeEqual`) com autorização por perfis (`admin`, `operator`, `commuter`, `student`) e proteção anti-IDOR.
- **Criptografia:** Senhas protegidas com **`scrypt`** + salt aleatório de 16 bytes por usuário; tráfego remoto sob **HTTPS/TLS 1.2+** e HSTS.
- **OWASP:** Prepared Statements contra SQL Injection, sanitização server-side anti-XSS, proteção anti-CSRF, CORS com allowlist explícita e Rate Limiting por IP.
- **Segredos:** `.env` bloqueado no `.gitignore` e `.env.example` versionado sem credenciais reais.

---

## Testes Automatizados e Evidências

Execute todas as suítes (unitárias + integração de API/segurança):
```bash
npm test
```
Para gerar relatório detalhado com cobertura:
```bash
npx jest --verbose --coverage
```
Veja os resultados registrados em [docs/tests/TEST_EVIDENCE.md](./docs/tests/TEST_EVIDENCE.md).

---

## Deploy em Produção

O projeto está pré-configurado para deploy unificado na **Vercel** (`vercel.json` + `api/index.js`) conectado a **TiDB Cloud (MySQL)** ou **Supabase (PostgreSQL)**. Siga o passo a passo completo em [docs/deploy/DEPLOY_GUIDE.md](./docs/deploy/DEPLOY_GUIDE.md).

---

## Padrão de Commits Semânticos (Git)

Este projeto adota **Conventional Commits** para histórico limpo e rastreável:

```bash
git init
git add .
git commit -m "feat(security): implementar scrypt, JWT com RBAC e middlewares OWASP"
git commit -m "docs(architecture): adicionar MER/DER, diagramas UML, OpenAPI e Postman"
git commit -m "test(api): adicionar suíte de integração de segurança, CORS, CSRF e RBAC"
git commit -m "docs(readme): criar documentação completa de instalação, deploy e pitch"
```

Prefixos recomendados: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `perf:`, `security:`.
