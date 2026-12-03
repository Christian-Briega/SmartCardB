# Diagramas UML — SmartCard BUS

Este documento reúne os principais diagramas UML exigidos pela arquitetura do projeto **SmartCard BUS**:
1. **Diagrama de Casos de Uso**
2. **Diagrama de Classes (Camadas e Entidades de Domínio)**
3. **Diagramas de Sequência dos Fluxos Críticos**

---

## 1. Diagrama de Casos de Uso

```mermaid
flowchart LR
    Passageiro(["Passageiro / Estudante"])
    Admin(["Administrador / Operador"])
    MercadoPago(["Gateway Mercado Pago"])

    subgraph Sistema["Sistema SmartCard BUS"]
        UC1["UC01 - Cadastrar Conta e Validar Unicidade"]
        UC2["UC02 - Autenticar com CPF/E-mail e JWT"]
        UC3["UC03 - Selecionar e Emitir Passe Digital"]
        UC4["UC04 - Consultar Saldo, Extrato e QR Code"]
        UC5["UC05 - Recarregar Passe via Pix ou Cartao"]
        UC6["UC06 - Transferir Saldo entre Passes ou Usuarios"]
        UC7["UC07 - Bloquear e Desbloquear Passe"]
        UC8["UC08 - Configurar Recarga Automatica"]
        UC9["UC09 - Gerenciar Plano Familia e Credito Emergencial"]
        UC10["UC10 - Enviar Comprovante Estudantil"]
        UC11["UC11 - Inativar Conta com Confirmacao de Senha"]
        UC12["UC12 - Listar Usuarios e Auditar Contas (RBAC)"]
        UC13["UC13 - Consultar Metricas Consolidadas (Admin)"]
        UC14["UC14 - Alterar Perfil/Role de Usuario (Admin)"]
        UC15["UC15 - Processar Webhook de Liquidacao Pix"]
    end

    Passageiro --> UC1
    Passageiro --> UC2
    Passageiro --> UC3
    Passageiro --> UC4
    Passageiro --> UC5
    Passageiro --> UC6
    Passageiro --> UC7
    Passageiro --> UC8
    Passageiro --> UC9
    Passageiro --> UC10
    Passageiro --> UC11

    Admin --> UC2
    Admin --> UC12
    Admin --> UC13
    Admin --> UC14

    UC5 --> MercadoPago
    MercadoPago --> UC15
```

---

## 2. Diagrama de Classes (Camadas e Entidades)

```mermaid
classDiagram
    class User {
        +string id
        +string name
        +string cpf
        +string email
        +string phone
        +UserRole role
        +KycStatus kycStatus
        +boolean isActive
        +boolean biometricsEnabled
        +boolean twoFactorEnabled
    }

    class PassCard {
        +string id
        +string userId
        +CardType type
        +string title
        +string number
        +number balance
        +number ridesCount
        +boolean isBlocked
        +string validity
        +number remainingQuota
    }
dsa
    class Transaction {
        +string id
        +string userId
        +string cardId
        +TransactionType type
        +string title
        +string subtitle
        +number amount
        +string date
        +string time
    }

    class AutoRechargeConfig {
        +string userId
        +boolean enabled
        +number threshold
        +number rechargeAmount
        +string paymentMethod
        +boolean notificationsWhatsapp
    }

    class MercadoPagoOrder {
        +string id
        +string mpPaymentId
        +string userId
        +string cardId
        +string operationType
        +string paymentMethod
        +number amount
        +string status
        +string pixQrCode
    }

    class CryptoUtils {
        +hashPasswordSecure(password) string
        +verifyPassword(password, hash) object
        +generateSessionToken(userId, email, role) string
        +verifySessionToken(token) object
        +generateCsrfToken() string
    }

    class AuthMiddleware {
        +optionalAuthenticate(req) AuthContext
        +requireAuth(req) AuthContext
        +requireRoles(req, roles) AuthContext
        +enforceSelfOrPrivileged(req, userId) void
    }

    class SecurityMiddleware {
        +isOriginAllowed(origin) boolean
        +sanitizePayload(data) object
        +enforceOriginAndCsrf(req, path) void
        +rateLimiter.check(req, scope) object
    }

    class AdminController {
        +handleGetCurrentAuthUser(req, res) Promise
        +handleAdminListUsers(req, res) Promise
        +handleAdminMetrics(req, res) Promise
        +handleAdminUpdateUserRole(req, res) Promise
    }

    class MysqlPoolService {
        +getMysqlPool() Pool
        +queryMysql(sql, params) Promise
        +runBootstrapMigrations() Promise
    }

    class MercadoPagoService {
        +createPixPayment(req) Promise
        +processCardOrCheckoutPayment(req) Promise
        +checkPaymentStatus(paymentId) Promise
    }

    User "1" --> "0..*" PassCard : possui
    User "1" --> "0..*" Transaction : realiza
    PassCard "1" --> "0..*" Transaction : registra
    User "1" --> "0..1" AutoRechargeConfig : configura
    User "1" --> "0..*" MercadoPagoOrder : cria
    AdminController --> AuthMiddleware : protege_via_RBAC
    AdminController --> MysqlPoolService : consulta
    AuthMiddleware --> CryptoUtils : valida_JWT
    SecurityMiddleware --> CryptoUtils : valida_CSRF
    MercadoPagoService --> MysqlPoolService : persiste_ordens
```

---

## 3. Diagramas de Sequência dos Fluxos Críticos

### 3.1 Fluxo Crítico 1 — Autenticação Segura (scrypt + JWT + RBAC)

```mermaid
sequenceDiagram
    autonumber
    actor U as Passageiro / Admin
    participant App as Frontend (React Native / Web)
    participant Sec as Security Middleware (CORS/CSRF/RateLimit)
    participant Val as Validator Middleware
    participant API as Backend Server (Auth)
    participant Cry as CryptoUtils (scrypt/JWT)
    participant DB as MySQL (smartcard_bus)

    U->>App: Informa CPF/E-mail e Senha
    App->>Sec: POST /api/auth/login (X-Security-Protocol)
    Sec->>Sec: Valida Origin (CORS), Anti-CSRF e Rate Limit
    Sec->>Val: Payload sanitizado (anti-XSS)
    Val->>API: Valida campos obrigatorios
    API->>DB: SELECT * FROM users WHERE email=? OR cpf=? (Prepared Statement)
    DB-->>API: Registro do usuario (password_hash, role, is_active)
    API->>Cry: verifyPassword(senha, password_hash)
    alt Senha invalida
        Cry-->>API: { valid: false }
        API-->>App: 401 Unauthorized (INVALID_CREDENTIALS)
    else Conta inativa
        API-->>App: 403 Forbidden (ACCOUNT_INACTIVE)
    else Credenciais validas
        Cry-->>API: { valid: true, needsRehash }
        opt Hash legado SHA-256
            API->>Cry: hashPasswordSecure(senha) [scrypt]
            API->>DB: UPDATE users SET password_hash = ?
        end
        API->>Cry: generateSessionToken(id, email, role)
        Cry-->>API: Token scbus.<payload>.<hmac>
        API->>DB: UPSERT user_sessions
        API-->>App: 200 OK { ok: true, token, state }
        App->>App: Salva Bearer Token em memoria/SecureStore
    end
```

### 3.2 Fluxo Crítico 2 — Recarga via Mercado Pago Pix + Webhook

```mermaid
sequenceDiagram
    autonumber
    actor U as Passageiro
    participant App as RechargeScreen / MercadoPagoService
    participant API as Backend REST API
    participant MP as API Mercado Pago
    participant DB as MySQL (ACID)

    U->>App: Seleciona Passe e Valor (ex: R$ 50,00 via Pix)
    App->>API: POST /api/mercadopago/pix
    API->>MP: POST /v1/payments (Idempotency-Key + Bearer Token)
    MP-->>API: paymentId + QR Code EMV + Base64
    API->>DB: INSERT INTO mercado_pago_payments (status='pending')
    API-->>App: 201 Created { orderId, paymentId, pixCopiaECola, qrCodeBase64 }
    App-->>U: Exibe QR Code e Codigo Copia e Cola

    U->>MP: Realiza pagamento Pix no banco
    MP->>API: POST /api/mercadopago/webhook { data: { id } }
    API->>DB: UPDATE mercado_pago_payments SET status='approved'
    API->>DB: UPDATE pass_cards SET balance = balance + amount
    API->>DB: INSERT INTO transactions (type='recharge')
    API-->>MP: 200 OK { received: true }

    App->>API: GET /api/mercadopago/status/:paymentId
    API-->>App: 200 OK { status: 'approved' }
    App-->>U: Exibe Comprovante e Saldo Atualizado
```

### 3.3 Fluxo Crítico 3 — Transferência Transacional de Saldo entre Passes

```mermaid
sequenceDiagram
    autonumber
    actor U as Passageiro Remetente
    participant App as TransferScreen
    participant API as Backend REST API
    participant DB as MySQL (Transaction Pool)

    U->>App: Seleciona passe origem, destino e valor
    App->>API: POST /api/cards/transfer (Authorization: Bearer JWT)
    API->>API: validateTransferPayload (valor > 0 e destino obrigatorio)
    API->>DB: BEGIN TRANSACTION
    API->>DB: UPDATE pass_cards SET balance = balance - ? WHERE id = ? AND balance >= ?
    API->>DB: UPDATE pass_cards SET balance = balance + ? WHERE id = destino
    API->>DB: INSERT INTO transactions (transfer_out e transfer_in)
    alt Sucesso em todas etapas
        API->>DB: COMMIT
        API-->>App: 200 OK { ok: true }
        App-->>U: Recibo de transferencia concluida
    else Falha em qualquer etapa
        API->>DB: ROLLBACK
        API-->>App: 500 Standardized Error (requestId)
    end
```

### 3.4 Fluxo Crítico 4 — Controle de Acesso Administrativo (RBAC)

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente HTTP
    participant Auth as AuthMiddleware (JWT + RBAC)
    participant Ctrl as AdminController
    participant DB as MySQL

    C->>Auth: GET /api/admin/metrics (Authorization: Bearer <token>)
    Auth->>Auth: verifySessionToken (HMAC-SHA256 + timingSafeEqual)
    alt Token ausente ou invalido
        Auth-->>C: 401 Unauthorized (UNAUTHORIZED)
    else Perfil != admin (ex: commuter)
        Auth-->>C: 403 Forbidden (FORBIDDEN)
    else Perfil == admin
        Auth->>Ctrl: req.auth = { userId, role: 'admin', permissions }
        Ctrl->>DB: Consultas agregadas (users, pass_cards, transactions, payments)
        DB-->>Ctrl: KPIs consolidados
        Ctrl-->>C: 200 OK { ok: true, metrics }
    end
```
