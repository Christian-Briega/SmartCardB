# Guia Completo de Deploy em Produção — SmartCard BUS

Este guia detalha como publicar o **SmartCard BUS** (Frontend Expo Web + Backend REST API Serverless + Banco de Dados em Nuvem com TLS) gratuitamente na **Vercel** + **TiDB Cloud** (MySQL 8 compatível) ou **Supabase**.

---

## Arquitetura de Produção

| Camada | Serviço Recomendado | Arquivo de Configuração |
| :--- | :--- | :--- |
| **Frontend Web (SPA)** | Vercel Static Build (`npx expo export -p web`) | `vercel.json` (`outputDirectory: dist`) |
| **Backend REST API** | Vercel Serverless Functions (`/api/*`) | `api/index.js` + `vercel.json` |
| **Banco de Dados Relacional** | TiDB Cloud Serverless (MySQL 8 com TLS 1.2) ou Railway MySQL | `backend/database/schema.sql` + `backend/db.js` |
| **Alternativa Cloud DB (Opcional)** | Supabase PostgreSQL (com RLS) | `backend/database/supabase_schema.sql` |

---

## Passo 1 — Provisionar o Banco de Dados em Nuvem (TiDB Cloud / MySQL)

1. Crie uma conta gratuita em https://tidbcloud.com (Serverless Tier — 100% compatível com MySQL 8 e TLS).
2. Crie um cluster Serverless e copie os parâmetros de conexão:
   - `MYSQL_HOST` (ex: `gateway01.us-east-1.prod.aws.tidbcloud.com`)
   - `MYSQL_PORT` (`4000` no TiDB Cloud ou `3306` em MySQL tradicional)
   - `MYSQL_USER`
   - `MYSQL_PASSWORD`
   - `MYSQL_DATABASE=smartcard_bus`
3. Abra o **SQL Editor** do painel do TiDB Cloud (ou cliente MySQL) e execute o script completo de `backend/database/schema.sql`.

---

## Passo 2 — Subir o Repositório para o GitHub

Caso a pasta local ainda não esteja conectada ao GitHub:

```bash
git init
git branch -M main
git add .
git commit -m "chore(release): preparar SmartCard BUS para deploy em producao"
git remote add origin https://github.com/<SEU_USUARIO>/<SEU_REPOSITORIO>.git
git push -u origin main
```

> Verifique antes do `git push` que o arquivo `.env` **não** aparece em `git status` (ele já está bloqueado no `.gitignore`).

---

## Passo 3 — Deploy na Vercel (Frontend + Backend unificados)

1. Acesse https://vercel.com e clique em **Add New → Project**.
2. Importe o repositório do GitHub.
3. Confirme as configurações (já detectadas via `vercel.json`):
   - **Build Command:** `npx expo export -p web`
   - **Output Directory:** `dist`
4. Em **Environment Variables**, adicione:

| Variável | Valor |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | Chave aleatória de 64+ chars (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `MYSQL_HOST` | Host do seu banco em nuvem |
| `MYSQL_PORT` | `4000` (TiDB) ou `3306` |
| `MYSQL_USER` | Usuário do banco |
| `MYSQL_PASSWORD` | Senha do banco |
| `MYSQL_DATABASE` | `smartcard_bus` |
| `MYSQL_SSL_REJECT_UNAUTHORIZED` | `true` |
| `ALLOWED_ORIGINS` | `https://<seu-projeto>.vercel.app` |
| `EXPO_PUBLIC_API_URL` | `https://<seu-projeto>.vercel.app/api` |
| `MP_ACCESS_TOKEN` | Token de produção/sandbox do Mercado Pago (opcional) |

5. Clique em **Deploy**.

---

## Passo 4 — Validação Pós-Deploy (Checklist de Banca)

Após concluir o deploy, valide os seguintes endpoints na URL pública (`https://<seu-projeto>.vercel.app`):

1. **Frontend:** Abra `https://<seu-projeto>.vercel.app` — verifique login, cadastro, tema claro/escuro e responsividade.
2. **Health Check API + Banco:** Acesse `https://<seu-projeto>.vercel.app/api/health` — deve retornar HTTP `200` com `"status": "online"` e `"passwordHashing": "scrypt"`.
3. **Swagger UI:** Acesse `https://<seu-projeto>.vercel.app/api/docs` — exibe a documentação interativa OpenAPI 3.0.3.
4. **HTTPS e Cabeçalhos de Segurança:** Inspecione em DevTools (aba Network) a presença de `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` e `X-Frame-Options: DENY`.
5. **Fluxo Completo E2E:** Crie uma conta, faça login, selecione um passe, realize uma recarga Pix e consulte o extrato persistido no banco.
