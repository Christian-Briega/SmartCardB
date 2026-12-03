# Pitch Final & Roteiro de Apresentação para a Banca — SmartCard BUS

> **Slides Interativos Prontos:** Abra [`docs/pitch/pitch-slides.html`](./pitch-slides.html) no navegador (Chrome/Edge) e pressione **F11** para apresentar em tela cheia usando as setas do teclado (`←` / `→`) ou exportar diretamente para PDF (`Ctrl + P`).

---

## Roteiro Minuto a Minuto (Duração sugerida: 7 a 10 minutos)

### Slide 1 — Capa & Propósito (0:00 – 0:45)
- **Fala:** "Olá banca! Apresentamos o **SmartCard BUS**, uma plataforma completa de bilhetagem digital e mobilidade urbana desenvolvida para eliminar filas de recarga, modernizar passes físicos e trazer segurança de nível bancário para o transporte coletivo."

### Slide 2 — O Problema Real (0:45 – 1:45)
- Filas em totens e pontos físicos para recarregar o bilhete único.
- Risco de perda/roubo do cartão físico sem bloqueio instantâneo.
- Falta de transparência em saldos, cotas estudantis e histórico de viagens.
- Sistemas legados sem proteção adequada contra fraudes e vazamentos de dados.

### Slide 3 — Nossa Solução: SmartCard BUS (1:45 – 2:45)
- Carteira digital multi-passe (Comum, Estudante, Universitário, VT, Idoso, PcD).
- Recarga instantânea via **Mercado Pago Pix (QR Code + Copia e Cola)** e Cartão.
- Transferência de saldo entre passes e para familiares, **Recarga Automática**, **Plano Família** e **Crédito Emergencial**.
- Aplicativo responsivo (Mobile, Tablet e Desktop) com modo claro/escuro e bloqueio instantâneo do cartão.

### Slide 4 — Arquitetura de Software & Banco de Dados (2:45 – 4:00)
- Mostrar o diagrama de arquitetura em camadas (`React Native/Expo` → `Node.js REST API / Vercel Serverless` → `MySQL 8 / Supabase`).
- Destacar o **MER/DER** com 11 entidades normalizadas, integridade referencial (`ON DELETE CASCADE`) e **transações ACID** (`BEGIN / COMMIT / ROLLBACK`) nas recargas e transferências.
- Destacar a documentação interativa **OpenAPI 3.0.3 / Swagger UI** (`/api/docs`) e coleção **Postman**.

### Slide 5 — Segurança da Informação (AppSec / OWASP) (4:00 – 5:15)
- **Autenticação & RBAC:** Tokens JWT HMAC-SHA256 com verificação em tempo constante e segregação de perfis (`admin`, `operator`, `commuter`, `student`) + defesa anti-IDOR.
- **Criptografia:** Senhas protegidas com **`scrypt`** + salt aleatório único por usuário (com migração transparente de hashes legados) e tráfego **HTTPS/TLS 1.2+**.
- **Defesa OWASP:** Prepared Statements (anti-SQLi), sanitização server-side (anti-XSS), proteção anti-CSRF, CORS com allowlist, Rate Limiting por IP e logs `pino` com redação LGPD.
- **Gestão de Segredos:** Zero credenciais hardcoded; `.env` ignorado no Git e `.env.example` documentado.

### Slide 6 — Qualidade e Testes Automatizados (5:15 – 6:15)
- Apresentar a suíte automatizada **Jest** validando regras de negócio (CPF, máscaras, recarga automática, Mercado Pago) e **testes reais de integração da API** (status codes, scrypt, JWT, RBAC 401/403/200, CORS, CSRF, XSS, Rate Limit 429 e tratamento global de erros).

### Slide 7 — Demonstração Ao Vivo (6:15 – 8:30)
1. Mostrar login/cadastro e dashboard responsivo com passes digitais.
2. Demonstrar bloqueio instantâneo de cartão e geração de cobrança Pix.
3. Abrir `/api/docs` (Swagger UI) e `/api/health` comprovando backend + banco funcionando.

### Slide 8 — Encerramento & Próximos Passos (8:30 – 9:30)
- Evoluções futuras: integração NFC/HCE direta em validadores de catraca, telemetria GPS em tempo real das linhas e aplicativo publicado nas lojas (Google Play / App Store via EAS Build).
- Abrir para perguntas da banca.
