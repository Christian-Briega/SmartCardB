# Modelo Conceitual (MER / DER) — SmartCard BUS

Este documento apresenta o **Modelo Entidade-Relacionamento (MER)** e o **Diagrama Entidade-Relacionamento (DER)** completo do banco de dados relacional do sistema **SmartCard BUS** (`smartcard_bus`), derivado diretamente do esquema físico oficial em `backend/database/schema.sql` e `backend/database/supabase_schema.sql`.

---

## 1. Diagrama Entidade-Relacionamento (DER)

```mermaid
erDiagram
    USERS ||--o| AUTO_RECHARGE_CONFIGS : "configura (1:1)"
    USERS ||--o| USUARIOS : "espelha_dados (1:1)"
    USERS ||--o{ USER_SESSIONS : "mantem (1:N)"
    USERS ||--o{ PASS_CARDS : "possui (1:N)"
    USERS ||--o{ TRANSACTIONS : "realiza (1:N)"
    USERS ||--o{ PAYMENT_CARDS : "cadastra (1:N)"
    USERS ||--o{ FAMILY_MEMBERS : "vincula (1:N)"
    USERS ||--o{ CREDIT_REQUESTS : "solicita (1:N)"
    USERS ||--o{ NOTIFICATIONS : "recebe (1:N)"
    USERS ||--o{ MERCADO_PAGO_PAYMENTS : "origina (1:N)"
    PASS_CARDS ||--o{ TRANSACTIONS : "registra (1:N)"
    PASS_CARDS ||--o{ MERCADO_PAGO_PAYMENTS : "recarrega (1:N)"
    USERS ||--o{ OTP_CODES : "valida_email (1:N logico)"

    USERS {
        varchar id PK "Identificador unico (usr_...)"
        varchar name UK "Nome completo (NOT NULL)"
        varchar cpf UK "CPF formatado (NOT NULL)"
        varchar email UK "E-mail unico (NOT NULL)"
        varchar phone UK "Celular/WhatsApp (NOT NULL)"
        varchar birth_date "Data de nascimento"
        varchar password_hash "Hash scrypt com salt unico"
        longtext avatar_uri "Foto de perfil (URI/Base64)"
        enum role "commuter|student|senior|corporate|operator|admin"
        enum kyc_status "unverified|pending|verified"
        tinyint biometrics_enabled "Biometria ativa (0/1)"
        tinyint two_factor_enabled "2FA ativo (0/1)"
        tinyint whatsapp_alerts "Alertas WhatsApp (0/1)"
        varchar google_account "Conta Google vinculada"
        varchar apple_account "Conta Apple vinculada"
        tinyint has_completed_pass_selection "Onboarding concluido"
        tinyint is_active "Conta ativa (1) ou inativa (0)"
        varchar status "ativo|inativo"
        timestamp created_at "Criacao do registro"
        timestamp updated_at "Ultima atualizacao"
    }

    USUARIOS {
        int id PK "AUTO_INCREMENT"
        varchar user_id UK "Referencia logica a users.id"
        varchar nome UK "Nome completo espelhado"
        varchar cpf UK "CPF espelhado"
        varchar email UK "E-mail espelhado"
        varchar telefone UK "Telefone espelhado"
        varchar data_nascimento "Data de nascimento"
        varchar senha "Hash da senha"
        decimal saldo "Saldo consolidado dos passes"
        tinyint ativo "Status booleano"
        varchar status "ativo|inativo"
        timestamp criado_em "Data de criacao"
    }

    USER_SESSIONS {
        varchar session_key PK "Chave da sessao/storage"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        longtext payload "Estado JSON / metadados da sessao"
        datetime expires_at "Expiracao da sessao"
        timestamp created_at "Criacao"
        timestamp updated_at "Atualizacao"
    }

    PASS_CARDS {
        varchar id PK "ID do cartao de transporte"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        varchar type "comum|estudante|universitario|vt|idoso|pcd|especial"
        varchar title "Titulo exibido no passe"
        varchar tag "Etiqueta tarifaria"
        varchar card_number "Numero impresso do passe"
        decimal balance "Saldo disponivel (DECIMAL 10,2)"
        int rides_count "Passagens equivalentes"
        varchar holder "Nome do titular"
        tinyint is_blocked "Passe bloqueado (0/1)"
        varchar color_start "Cor primaria do gradiente"
        varchar color_end "Cor secundaria do gradiente"
        varchar validity "Validade (ex: Dez / 2027)"
        int remaining_quota "Cota estudantil restante"
        timestamp created_at "Criacao"
        timestamp updated_at "Atualizacao"
    }

    TRANSACTIONS {
        varchar id PK "ID da transacao"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        varchar card_id FK "Ref pass_cards.id (ON DELETE CASCADE)"
        enum type "recharge|ride|transfer_in|transfer_out"
        varchar title "Descricao principal"
        varchar subtitle "Metodo / detalhe"
        decimal amount "Valor financeiro (DECIMAL 10,2)"
        varchar tx_date "Data exibida"
        varchar tx_time "Horario exibido"
        varchar icon "Icone de interface"
        timestamp created_at "Timestamp do lancamento"
    }

    PAYMENT_CARDS {
        varchar id PK "ID do cartao bancario"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        varchar name "Apelido do cartao"
        varchar card_number_masked "Numero mascarado (PCI-safe)"
        varchar holder "Nome no cartao"
        varchar brand "Bandeira (Visa/Mastercard)"
        timestamp created_at "Criacao"
    }

    AUTO_RECHARGE_CONFIGS {
        varchar user_id PK,FK "Ref users.id (1:1 ON DELETE CASCADE)"
        tinyint enabled "Recarga automatica ativa"
        decimal threshold "Saldo minimo gatilho"
        decimal recharge_amount "Valor da recarga automatica"
        varchar payment_method "Metodo de cobranca"
        tinyint notifications_whatsapp "Avisar por WhatsApp"
        timestamp updated_at "Atualizacao"
    }

    FAMILY_MEMBERS {
        varchar id PK "ID do dependente"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        varchar name "Nome do dependente"
        varchar email "E-mail do dependente"
        varchar birth_date "Data de nascimento"
        timestamp created_at "Criacao"
    }

    CREDIT_REQUESTS {
        varchar id PK "ID da solicitacao"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        enum request_type "balance_loan|credit_reserve"
        decimal amount "Valor solicitado"
        varchar payment_method "Forma de quitacao"
        enum status "pending|approved|settled"
        datetime requested_at "Data/hora da solicitacao"
        timestamp created_at "Criacao"
    }

    NOTIFICATIONS {
        varchar id PK "ID da notificacao"
        varchar user_id FK "Ref users.id (ON DELETE CASCADE)"
        varchar title "Titulo do alerta"
        text message "Conteudo da mensagem"
        enum type "recharge|security|transit|promo"
        tinyint is_read "Lida (0/1)"
        varchar icon "Icone exibido"
        varchar time_label "Rotulo temporal"
        timestamp created_at "Criacao"
    }

    MERCADO_PAGO_PAYMENTS {
        varchar id PK "ID interno da ordem"
        varchar mp_payment_id "ID oficial Mercado Pago"
        varchar user_id FK "Ref users.id"
        varchar card_id FK "Ref pass_cards.id (opcional)"
        varchar operation_type "recharge|transfer|balance_loan|credit_reserve"
        varchar payment_method "pix|credit_card|debit_card"
        decimal amount "Valor cobrado"
        varchar description "Descricao do pagamento"
        varchar status "pending|approved|rejected"
        text pix_qr_code "Payload EMV Pix Copia e Cola"
        longtext pix_qr_code_base64 "Imagem QR Code Base64"
        varchar target_info "Destino (quando transferencia)"
        datetime expires_at "Expiracao do Pix"
        timestamp created_at "Criacao"
        timestamp updated_at "Atualizacao"
    }

    OTP_CODES {
        int id PK "AUTO_INCREMENT"
        varchar email "E-mail destinatario"
        varchar phone_digits "Telefone normalizado"
        varchar code "Codigo OTP de 6 digitos"
        varchar channel "email|sms|whatsapp"
        varchar delivery_status "Status do disparo"
        tinyint used "Codigo ja utilizado (0/1)"
        datetime expires_at "Validade do codigo"
        timestamp created_at "Criacao"
    }
```

---

## 2. Matriz de Relacionamentos e Cardinalidades

| Entidade Origem | Relacionamento | Entidade Destino | Cardinalidade | Integridade Referencial | Regra de Negócio |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `USERS` | possui | `PASS_CARDS` | **1 : N** | `ON DELETE CASCADE` | Um passageiro pode ter múltiplos passes (Comum, Estudante, Vale-Transporte, Idoso, PcD). |
| `USERS` | realiza | `TRANSACTIONS` | **1 : N** | `ON DELETE CASCADE` | Todo movimento financeiro pertence a um titular para extrato e auditoria. |
| `PASS_CARDS` | registra | `TRANSACTIONS` | **1 : N** | `ON DELETE CASCADE` | Cada recarga, viagem ou transferência altera e registra histórico em um passe específico. |
| `USERS` | configura | `AUTO_RECHARGE_CONFIGS` | **1 : 1** | `PK + FK ON DELETE CASCADE` | Cada usuário mantém exatamente uma configuração ativa/inativa de recarga automática. |
| `USERS` | espelha | `USUARIOS` | **1 : 1** | Sincronização de aplicação (`UK user_id`) | Tabela espelho em Português para consulta administrativa e saldo consolidado. |
| `USERS` | mantém | `USER_SESSIONS` | **1 : N** | `ON DELETE CASCADE` | Armazena sessões ativas e chaves de estado seguro (substituindo `localStorage`). |
| `USERS` | cadastra | `PAYMENT_CARDS` | **1 : N** | `ON DELETE CASCADE` | Armazena apenas dados mascarados (`card_number_masked`) dos cartões de pagamento. |
| `USERS` | vincula | `FAMILY_MEMBERS` | **1 : N** | `ON DELETE CASCADE` | Dependentes vinculados ao Plano Família Integrado de um titular. |
| `USERS` | solicita | `CREDIT_REQUESTS` | **1 : N** | `ON DELETE CASCADE` | Histórico de pedidos de Empréstimo Emergencial (`balance_loan`) e Reserva (`credit_reserve`). |
| `USERS` | recebe | `NOTIFICATIONS` | **1 : N** | `ON DELETE CASCADE` | Alertas de recarga, segurança, validação estudantil e mobilidade urbana. |
| `USERS` | origina | `MERCADO_PAGO_PAYMENTS` | **1 : N** | Relacionamento indexado (`idx_mp_payments_user`) | Ordens Pix e Cartão rastreadas por `mp_payment_id` e liquidadas via Webhook. |
| `PASS_CARDS` | é recarregado por | `MERCADO_PAGO_PAYMENTS` | **1 : N** | Relacionamento opcional (`card_id NULL`) | Vincula ordens de recarga ao passe de destino; nulo para operações sem passe específico. |
| `USERS` | transfere para `USERS` (via `TRANSACTIONS`) | `USERS` | **N : N (resolvido por `TRANSACTIONS`)** | Par `transfer_out` + `transfer_in` | Transferências entre passageiros geram débito no remetente e crédito no passe do destinatário em transação ACID. |

---

## 3. Regras de Integridade, Unicidade e Segurança no Modelo

1. **Unicidade de Dados Pessoais (Anti-Duplicidade):** A tabela `users` impõe índices `UNIQUE` em `cpf`, `email`, `phone` e `name`, impedindo cadastros duplicados.
2. **Transações ACID Financeiras:** Operações de recarga (`POST /api/cards/:cardId/recharge`) e transferência (`POST /api/cards/transfer`) executam dentro de `BEGIN TRANSACTION / COMMIT / ROLLBACK`, garantindo consistência entre `pass_cards.balance` e `transactions`.
3. **Soft-Delete / Inativação Segura:** A desativação de conta atualiza `users.is_active = 0`, `status = 'inativo'` e bloqueia automaticamente todos os cartões do usuário (`pass_cards.is_blocked = 1`), preservando trilha de auditoria financeira.
4. **Proteção de Dados Sensíveis (LGPD/PCI):** Senhas são armazenadas exclusivamente como hash `scrypt` (`password_hash`) com salt aleatório por usuário, e cartões bancários armazenam somente número mascarado (`card_number_masked`).
5. **Isolamento em Nuvem (Supabase/PostgreSQL):** O esquema PostgreSQL (`backend/database/supabase_schema.sql` e `src/database/schema.sql`) ativa **Row Level Security (RLS)** nas tabelas críticas.
