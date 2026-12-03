import { getApiAuthToken } from './mysqlApiService';

export interface AssistantHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantWalletContext {
  firstName?: string;
  currentScreen?: string;
  cards: Array<{
    title: string;
    type: string;
    balance: number;
    ridesCount: number;
    fare: number;
    isBlocked: boolean;
    isSelected: boolean;
    validity?: string;
    remainingQuota?: number;
  }>;
  autoRecharge?: {
    enabled: boolean;
    threshold: number | null;
    rechargeAmount: number | null;
  };
  familyMembersCount?: number;
  hasActiveLoan?: boolean;
  activeLoanAmount?: number;
  hasActiveReserve?: boolean;
  activeReserveAmount?: number;
  recentTransactions?: Array<{
    title: string;
    type: string;
    amount: number;
    date: string;
  }>;
}

export interface AssistantReplyResult {
  reply: string;
  provider: string;
  model: string;
  online: boolean;
  rateLimited?: boolean;
}

function getCandidateApiBases(): string[] {
  const bases = new Set<string>();
  if (process.env.EXPO_PUBLIC_API_URL) {
    bases.add(process.env.EXPO_PUBLIC_API_URL);
  }
  bases.add('http://localhost:3001/api');
  bases.add('http://127.0.0.1:3001/api');
  if (typeof window !== 'undefined' && window.location?.origin) {
    bases.add(`${window.location.origin}/api`);
  }
  return Array.from(bases);
}

function buildDirectSystemPrompt(ctx: AssistantWalletContext): string {
  const cardLines =
    ctx.cards.length > 0
      ? ctx.cards
          .map(
            (c) =>
              `- ${c.title} (${c.type})${c.isSelected ? ' [EM USO]' : ''}: saldo R$ ${c.balance
                .toFixed(2)
                .replace('.', ',')}, ~${c.ridesCount} viagens, ${
                c.fare === 0 ? 'tarifa isenta' : `tarifa R$ ${c.fare.toFixed(2).replace('.', ',')}`
              }, ${c.isBlocked ? 'BLOQUEADO' : 'ativo'}`
          )
          .join('\n')
      : '- Nenhum passe vinculado ainda.';

  return [
    'Você é o Assistente Virtual oficial com IA do aplicativo SmartCard BUS (bilhetagem digital e mobilidade urbana).',
    'Responda sempre em português do Brasil, de forma educada, objetiva e curta (máx. 3 parágrafos ou lista breve).',
    'Recursos oficiais do app: Passes Comum (R$ 4,40), Escolar/Universitário (meia-tarifa R$ 2,20 com renovação de comprovante em Meus Cartões), VT (R$ 4,40), PCD/Idoso (gratuitos), Especial (R$ 4,40); Recarga de R$ 10 a R$ 5.000 sem taxas via Mercado Pago Pix ou Cartão (não há boleto); Transferência de R$ 1 a R$ 5.000 sem taxas; Catraca QR com token rotativo a cada 15s (debita tarifa real e bloqueia passes bloqueados); Recarga Automática por saldo mínimo (mín. R$ 10); Plano Família (até 4 dependentes + titular); Empréstimo de Saldo e Reserva de Crédito (R$ 10 a R$ 50).',
    'Nunca peça senhas, CPF completo ou CVV.',
    `Contexto real da carteira do passageiro (${ctx.firstName || 'Passageiro'}):`,
    cardLines,
    ctx.autoRecharge?.enabled
      ? `Recarga Automática: ATIVA (gatilho R$ ${ctx.autoRecharge.threshold}, valor R$ ${ctx.autoRecharge.rechargeAmount}).`
      : 'Recarga Automática: desativada.',
  ].join('\n');
}

function buildClientFallback(message: string, ctx: AssistantWalletContext): AssistantReplyResult {
  const lower = message.toLowerCase();
  const active = ctx.cards.find((c) => c.isSelected) || ctx.cards[0] || null;
  const prefix = ctx.firstName ? `${ctx.firstName}, ` : '';

  if (lower.includes('saldo') || lower.includes('viage') || lower.includes('quanto')) {
    if (active) {
      const bal = active.balance.toFixed(2).replace('.', ',');
      const rides =
        active.fare === 0 ? 'com tarifa isenta' : `(~${active.ridesCount} viagens disponíveis)`;
      return {
        reply: `${prefix}seu ${active.title} está ${active.isBlocked ? 'BLOQUEADO' : 'ativo'} com saldo de R$ ${bal} ${rides}.`,
        provider: 'smartcard-local-fallback',
        model: 'contextual-rules',
        online: false,
      };
    }
    return {
      reply: `${prefix}você ainda não possui passes vinculados. Acesse "Meus Cartões" para emitir seu passe digital.`,
      provider: 'smartcard-local-fallback',
      model: 'contextual-rules',
      online: false,
    };
  }

  if (lower.includes('recarga') || lower.includes('pix')) {
    return {
      reply: `${prefix}abra a aba "Recarga", informe entre R$ 10,00 e R$ 5.000,00 (sem taxas) e pague via Pix ou Cartão pelo Mercado Pago.`,
      provider: 'smartcard-local-fallback',
      model: 'contextual-rules',
      online: false,
    };
  }

  if (lower.includes('catraca') || lower.includes('qr')) {
    return {
      reply: active?.isBlocked
        ? `${prefix}seu ${active.title} está bloqueado. Desbloqueie-o em "Meus Cartões" antes de usar a Catraca QR.`
        : `${prefix}toque em "CATRACA" (menu inferior) ou "Catraca QR" (menu lateral) para gerar o QR Code dinâmico e validar o embarque.`,
      provider: 'smartcard-local-fallback',
      model: 'contextual-rules',
      online: false,
    };
  }

  if (lower.includes('estud') || lower.includes('comprovante') || lower.includes('meia')) {
    return {
      reply: `${prefix}os passes Escolar e Universitário pagam meia-tarifa (R$ 2,20). Para renovar a validade, vá em "Meus Cartões" → "Renovar Comprovante Estudantil".`,
      provider: 'smartcard-local-fallback',
      model: 'contextual-rules',
      online: false,
    };
  }

  return {
    reply: `${prefix}no momento o serviço de IA online está temporariamente indisponível, mas posso ajudar com saldo, recarga Pix/Cartão, Catraca QR, transferência, passe estudantil e bloqueio no SmartCard BUS.`,
    provider: 'smartcard-local-fallback',
    model: 'contextual-rules',
    online: false,
  };
}

export async function sendMessageToAiAssistant(
  message: string,
  history: AssistantHistoryItem[],
  appContext: AssistantWalletContext
): Promise<AssistantReplyResult> {
  const token = getApiAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Security-Protocol': 'Anti-Gravidade-v1',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  // 1. Tenta via Backend API (/api/assistant/chat) — evita CORS e usa provedores configurados no servidor
  for (const baseUrl of getCandidateApiBases()) {
    try {
      const response = await fetch(`${baseUrl}/assistant/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message, history, appContext }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data?.ok && typeof data.reply === 'string' && data.reply.trim()) {
          return {
            reply: data.reply.trim(),
            provider: data.provider || 'backend-ai',
            model: data.model || 'online-ai',
            online: Boolean(data.online),
            rateLimited: Boolean(data.rateLimited),
          };
        }
      }
    } catch {
      // Backend local pode não estar rodando; tenta próximo host ou chamada direta gratuita
    }
  }

  // 2. Fallback direto para IA online gratuita sem chave (Pollinations.ai) caso rode apenas o Frontend Web/Mobile
  try {
    const directMessages = [
      { role: 'system', content: buildDirectSystemPrompt(appContext) },
      ...history.slice(-6),
      { role: 'user', content: message.trim() },
    ];
    const directRes = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai',
        messages: directMessages,
        temperature: 0.4,
      }),
    });

    if (directRes.ok) {
      const data = await directRes.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) {
        return {
          reply: content.trim(),
          provider: 'pollinations',
          model: data?.model || 'openai',
          online: true,
        };
      }
    }
  } catch {
    // Sem rede ou bloqueio temporário -> usa fallback contextual inteligente
  }

  return buildClientFallback(message, appContext);
}
