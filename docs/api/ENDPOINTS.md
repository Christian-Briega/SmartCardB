# Documentação de Endpoints (API REST) — SmartCard BUS

- **Especificação OpenAPI 3.0.3 (Swagger JSON):** [`docs/api/openapi.json`](./openapi.json)
- **Swagger UI Interativo (com servidor rodando):** `http://localhost:3001/api/docs`
- **Coleção Postman / Insomnia:** [`docs/api/SmartCardBUS.postman_collection.json`](./SmartCardBUS.postman_collection.json)

---

## Tabela Completa de Rotas HTTP

| Método | Rota | Autenticação / RBAC | Descrição | Status Codes |
| :---: | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Pública | Status do servidor, banco MySQL e recursos de segurança | `200`, `500` |
| `POST` | `/api/assistant/chat` | Pública / JWT opcional | Assistente Virtual com IA online gratuita (contexto real da carteira) | `200`, `400`, `429` |
| `GET` | `/api/docs` | Pública | Interface visual Swagger UI | `200` |
| `GET` | `/api/docs/openapi.json` | Pública | Contrato OpenAPI 3.0.3 em JSON | `200`, `404` |
| `GET` | `/api/auth/csrf-token` | Pública | Gera token anti-CSRF assinado (TTL 2h) | `200` |
| `POST` | `/api/auth/register` | Pública (Rate Limit) | Cadastra usuário com validação de entrada, unicidade e hash `scrypt` | `201`, `400`, `409`, `429` |
| `POST` | `/api/auth/login` | Pública (Rate Limit) | Login por CPF ou e-mail; emite token JWT com `role` RBAC | `200`, `400`, `401`, `403`, `429` |
| `GET` | `/api/auth/me` | **Bearer JWT** | Retorna perfil autenticado e lista de permissões RBAC | `200`, `401`, `404` |
| `POST` | `/api/auth/logout` | Pública | Encerra sessão ativa na tabela `user_sessions` | `200` |
| `POST` | `/api/auth/login-phone` | Pública | Login por telefone ou e-mail | `200`, `403`, `404` |
| `POST` | `/api/auth/social` | Pública | Autenticação/vínculo Google ou Apple | `200` |
| `POST` | `/api/auth/reset-password` | Pública (Rate Limit) | Redefine senha com hash `scrypt` | `200`, `400`, `404`, `429` |
| `GET` | `/api/session/current` | Pública | Restaura estado da sessão ativa ao abrir o app | `200` |
| `GET` | `/api/admin/users` | **RBAC: `admin`, `operator`** | Lista paginada de usuários cadastrados | `200`, `401`, `403` |
| `GET` | `/api/admin/metrics` | **RBAC: `admin`** | Métricas consolidadas do sistema (KPIs) | `200`, `401`, `403` |
| `PATCH` | `/api/admin/users/:userId/role` | **RBAC: `admin`** | Atualiza papel/perfil RBAC de um usuário | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/api/users/:userId/state` | JWT (Anti-IDOR) | Estado completo do usuário (passes, extrato, cartões, alertas) | `200`, `403`, `404` |
| `PATCH` | `/api/users/:userId` | JWT (Anti-IDOR) | Atualiza nome, e-mail, telefone, avatar, biometria e 2FA | `200`, `403`, `404` |
| `POST` | `/api/users/inactivate-account` | Confirmação de senha | Inativa conta (`is_active = 0`) e bloqueia todos os cartões | `200`, `400`, `401`, `404` |
| `PUT` | `/api/users/:userId/auto-recharge` | Sessão/JWT | Configura Recarga Automática (gatilho e valor) | `200` |
| `POST` | `/api/cards` | Sessão/JWT | Emite ou vincula novo cartão de transporte | `201` |
| `PATCH` | `/api/cards/:cardId/block` | Sessão/JWT | Alterna bloqueio temporário de segurança do cartão | `200` |
| `POST` | `/api/cards/:cardId/recharge` | Sessão/JWT | Recarga transacional ACID (`pass_cards` + `transactions` + `notifications`) | `200`, `400` |
| `POST` | `/api/cards/transfer` | Sessão/JWT | Transferência transacional ACID entre passes/usuários | `200`, `400` |
| `POST` | `/api/cards/:cardId/student-proof` | Sessão/JWT | Envia comprovante estudantil e renova validade/cota | `200` |
| `POST` | `/api/payment-cards` | Sessão/JWT | Cadastra cartão bancário mascarado | `201` |
| `DELETE` | `/api/payment-cards/:id` | Sessão/JWT | Remove cartão bancário cadastrado | `200` |
| `POST` | `/api/family-members` | Sessão/JWT | Vincula dependente ao Plano Família | `201` |
| `DELETE` | `/api/family-members/:id` | Sessão/JWT | Remove dependente do Plano Família | `200` |
| `POST` | `/api/credit-requests` | Sessão/JWT | Solicita empréstimo emergencial ou reserva de crédito | `201`, `400` |
| `POST` | `/api/credit-requests/settle` | Sessão/JWT | Quita empréstimo emergencial ou reserva de crédito | `200` |
| `PATCH` | `/api/notifications/:id/read` | Sessão/JWT | Marca notificação como lida | `200` |
| `POST` | `/api/mercadopago/pix` | Sessão/JWT | Gera cobrança Pix (EMV + QR Code Base64) | `201` |
| `POST` | `/api/mercadopago/card-payment` | Sessão/JWT | Processa pagamento via cartão / Checkout Pro | `200` |
| `POST` | `/api/mercadopago/approve/:orderId` | Sessão/JWT | Aprova/liquida ordem Pix | `200` |
| `GET` | `/api/mercadopago/status/:paymentId` | Sessão/JWT | Consulta status do pagamento no Mercado Pago / MySQL | `200` |
| `POST` | `/api/mercadopago/webhook` | Webhook Mercado Pago | Liquidação automática de recargas Pix aprovadas | `200`, `400` |
| `GET/PUT/DELETE` | `/api/storage/:key` | Sessão | Persistência de chaves seguras em `user_sessions` | `200` |

---

## Formato Padrão de Resposta de Erro

Todas as exceções são tratadas globalmente em `backend/utils/errors.js` e retornam o contrato padronizado abaixo (sem expor stack traces ou mensagens internas de SQL em produção):

```json
{
  "ok": false,
  "error": "Valor inválido. O valor deve estar entre R$ 1.00 e R$ 5000.00.",
  "code": "VALIDATION_ERROR",
  "statusCode": 400,
  "details": [
    {
      "field": "amount",
      "message": "Deve estar entre 1 e 5000."
    }
  ],
  "requestId": "9c6f0d1b-4c55-4b11-94da-5130f3d720a4",
  "timestamp": "2026-12-03T12:00:00.000Z"
}
```
