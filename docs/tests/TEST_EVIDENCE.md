# Evidências de Testes Automatizados e API — SmartCard BUS

Este documento registra as evidências oficiais de execução da suíte automatizada (**Jest 30 + ts-jest**) e da coleção de testes de API (**Postman / Insomnia + OpenAPI 3.0.3**).

---

## 1. Resumo Executivo da Execução

- **Framework:** Jest 30.5.2 + ts-jest 29.4.15 (Node.js v22.17.0)
- **Comando Executado:** `npx jest --verbose`
- **Data da Execução:** 03/12/2026
- **Resultado:** **9 de 9 suítes aprovadas (`100%`) — 61 de 61 testes aprovados (`0` falhas)**
- **Tempo Total:** `9.008 s`

---

## 2. Cobertura por Suíte de Testes

| # | Suíte de Teste | Tipo | Cenários Cobertos | Qtd. Testes | Status |
| :-: | :--- | :--- | :--- | :-: | :-: |
| 1 | `__tests__/backendApiSecurity.test.ts` | Integração HTTP / AppSec | Hash `scrypt` + migração legado, JWT+RBAC (`admin`/`operator`/`commuter`), Anti-IDOR, CORS allowlist, Anti-CSRF, XSS/Prototype Pollution, Rate Limit (`429`), Validação (`400`), Erros padronizados (`404`/`500`), Health, Swagger/OpenAPI | 14 | **PASS** |
| 2 | `__tests__/autoRecharge.test.ts` | Unitário (Negócio) | Validação de regras de recarga automática, gatilho de saldo mínimo e cálculo de viagens | 10 | **PASS** |
| 3 | `__tests__/formSecurity.test.ts` | Unitário (Segurança UI) | Sanitização anti-XSS, medidor de força de senha e rate limiter de login | 8 | **PASS** |
| 4 | `__tests__/cryptoAndSecurity.test.ts` | Unitário (Criptografia) | SHA-256, UUIDv4, chave biométrica, JWT cliente, SecureStorage e SSL Pinning HTTPS | 7 | **PASS** |
| 5 | `__tests__/inputMasks.test.ts` | Unitário (Validação) | Máscaras de CPF, e-mail, telefone fixo/celular, nome, data, cartão e moeda | 6 | **PASS** |
| 6 | `__tests__/isValidCpf.test.ts` | Unitário (Domínio) | Validação algorítmica de dígitos verificadores de CPF | 5 | **PASS** |
| 7 | `__tests__/mercadoPagoService.test.ts` | Integração (Pagamentos) | Cobrança Pix EMV + QR Code, persistência local, aprovação Pix e Checkout Cartão | 5 | **PASS** |
| 8 | `__tests__/cloudAndProtocol.test.ts` | Integração (Infra/Cloud) | Token HMAC-SHA256 backend, hash backend, configuração Supabase e Skeleton Loading | 4 | **PASS** |
| 9 | `__tests__/mysqlApiService.test.ts` | Integração (Serviço API) | Contratos `mysqlApiService` e persistência segura sem `window.localStorage` | 2 | **PASS** |
| — | **TOTAL** | — | — | **61** | **100% PASS** |

---

## 3. Log Integral de Execução (`npx jest --verbose`)

```text
PASS __tests__/cryptoAndSecurity.test.ts
  Protocolo Anti-Gravidade - Criptografia e Segurança Bancária
    CryptoService
      √ deve gerar hash SHA-256 consistente e determinístico (14 ms)
      √ deve gerar UUID v4 seguro (3 ms)
      √ deve derivar chave biométrica vinculada ao usuário (1 ms)
      √ deve gerar JWT assinado para autenticação bancária (2 ms)
    SecureStorage Service (Keychain / Keystore)
      √ deve salvar, recuperar e deletar token seguro (100 ms)
    SSL Pinning e Validação de Rede
      √ deve aceitar conexões HTTPS válidas (1 ms)
      √ deve rejeitar conexões HTTP inseguras contra ataques MitM (1 ms)

PASS __tests__/autoRecharge.test.ts
  Protocolo Anti-Gravidade - Recarga Automática
    validateAutoRechargeConfig
      √ deve aprovar configuração quando o recurso estiver desativado (1 ms)
      √ deve aprovar uma configuração completa e válida (1 ms)
      √ deve rejeitar se não houver cartão de transporte selecionado (1 ms)
      √ deve rejeitar recarga com limite inferior a R$ 10,00
      √ deve rejeitar recarga com valor menor que R$ 10,00 (1 ms)
      √ deve rejeitar se não houver método de pagamento selecionado (1 ms)
    shouldTriggerAutoRecharge
      √ deve disparar quando saldo estiver estritamente abaixo do limite
      √ deve disparar quando saldo for exatamente igual ao limite (1 ms)
      √ não deve disparar quando saldo for superior ao limite (1 ms)
    calculateRechargeResult
      √ deve calcular corretamente novo saldo e número de viagens na tarifa padrão (R$ 4,40) (1 ms)

PASS __tests__/backendApiSecurity.test.ts
  Backend REST API - Segurança (AppSec/OWASP), RBAC, Validação e OpenAPI
    1. Criptografia de Senhas (scrypt) e JWT com RBAC
      √ deve gerar hash scrypt com salt único por senha e validar corretamente (357 ms)
      √ deve validar hash legado SHA-256 sinalizando migração automática (needsRehash) (1 ms)
      √ deve emitir e verificar token JWT contendo perfil RBAC (3 ms)
    2. Health, Swagger/OpenAPI e Cabeçalhos OWASP
      √ deve retornar 200 em /api/health com cabeçalhos de segurança OWASP (29 ms)
      √ deve servir especificação OpenAPI 3.0.3 em /api/docs/openapi.json e Swagger UI em /api/docs (18 ms)
    3. Proteções OWASP (CORS, CSRF, XSS e Rate Limit)
      √ deve permitir origem autorizada no CORS e bloquear origem maliciosa com 403 (5 ms)
      √ deve bloquear POST de navegador sem proteção anti-CSRF e aceitar com X-CSRF-Token válido (8 ms)
      √ deve sanitizar payload contra XSS e Prototype Pollution no servidor (1 ms)
      √ deve aplicar Rate Limiting (429) contra força bruta em /api/auth/login (26 ms)
    4. Validação de Entrada e Tratamento Global de Erros
      √ deve rejeitar cadastro inválido e recarga negativa com 400 VALIDATION_ERROR (11 ms)
      √ deve retornar 400 para JSON malformado, 404 padronizado e ocultar detalhes SQL em 500 (6 ms)
    5. Controle de Acesso RBAC (Admin vs. Operator vs. Usuário) e Anti-IDOR
      √ deve exigir token Bearer em /api/auth/me e retornar permissões RBAC (7 ms)
      √ deve bloquear usuário comum em rotas admin (403) e liberar apenas perfis autorizados (25 ms)
      √ deve impedir IDOR quando passageiro tenta acessar estado de outro usuário (2 ms)

PASS __tests__/cloudAndProtocol.test.ts
  Infraestrutura Cloud (Supabase + Vercel) e Protocolo Anti-Gravidade
    √ deve gerar e validar token HMAC-SHA256 de sessão bancária no backend (3 ms)
    √ deve gerar hash determinístico e seguro para senhas no backend (1 ms)
    √ deve configurar credenciais do Supabase dinamicamente e validar estado (2 ms)
    √ deve exportar todos os componentes de Skeleton Loading do Protocolo Anti-Gravidade (2 ms)

PASS __tests__/inputMasks.test.ts
  Validação e Máscaras de Campos (inputMasks)
    √ 6 testes aprovados

PASS __tests__/formSecurity.test.ts
  Protocolo Anti-Gravidade - Segurança de Formulários & Login
    √ 8 testes aprovados

PASS __tests__/isValidCpf.test.ts
  Protocolo Anti-Gravidade - Validador de CPF
    √ 5 testes aprovados

PASS __tests__/mysqlApiService.test.ts
  Integração com Banco de Dados MySQL e Backend API
    √ 2 testes aprovados

PASS __tests__/mercadoPagoService.test.ts (5.801 s)
  Protocolo Anti-Gravidade - Integração Mercado Pago
    √ 5 testes aprovados

Test Suites: 9 passed, 9 total
Tests:       61 passed, 61 total
Snapshots:   0 total
Time:        9.008 s
```

---

## 4. Artefatos Complementares de Teste de API

- **Coleção Postman / Insomnia:** [`docs/api/SmartCardBUS.postman_collection.json`](../api/SmartCardBUS.postman_collection.json) (com scripts `pm.test(...)` e captura automática de `jwtToken` e `csrfToken`).
- **Swagger UI Interativo:** `http://localhost:3001/api/docs` (carregado a partir de [`docs/api/openapi.json`](../api/openapi.json)).
