/**
 * SmartCard BUS - Controlador do Assistente Virtual com IA Online Gratuita
 *
 * Cadeia de provedores online gratuitos (em ordem de prioridade):
 * 1. Groq Free Tier (se GROQ_API_KEY estiver configurada)
 * 2. Google Gemini Free Tier (se GEMINI_API_KEY estiver configurada)
 * 3. OpenRouter Free Models (se OPENROUTER_API_KEY estiver configurada)
 * 4. Pollinations.ai OpenAI-compatible (100% gratuito, sem necessidade de chave!)
 * 5. Fallback contextual inteligente usando os dados reais da carteira (caso offline/cooldown)
 */

const { ValidationError } = require('../utils/errors');
const { logger } = require('../utils/logger');

const SMARTCARD_BUS_KNOWLEDGE = `Você é o Assistente Virtual oficial com IA do aplicativo SmartCard BUS (plataforma de bilhetagem digital e mobilidade urbana).
Responda SEMPRE em português do Brasil, de forma educada, clara, objetiva e concisa (máximo 3 parágrafos curtos ou lista curta em tópicos).

=== CONHECIMENTO OFICIAL DO APLICATIVO SMARTCARD BUS ===
1. MODALIDADES DE PASSE E TARIFAS:
   - Passe Comum: tarifa padrão de R$ 4,40 por viagem.
   - Passe Escolar e Passe Universitário: meia-tarifa de 50% (R$ 2,20 por viagem) + cota mensal de viagens. A renovação do comprovante estudantil (PDF/JPG/PNG) é feita em "Meus Cartões" -> "Renovar Comprovante Estudantil".
   - Vale-Transporte (VT): tarifa de R$ 4,40, com extrato corporativo e sincronização de benefício corporativo em "Meus Cartões".
   - Passe PCD Gratuito e Passe Idoso Gratuito (60+): isenção tarifária total (R$ 0,00).
   - Passe Especial: destinado a representantes e atendidos por entidades beneficentes (R$ 4,40).

2. RECARGA DE SALDO:
   - Menu "Recarga" (barra inferior) ou "Recarga Pix" (menu lateral).
   - Valor permitido: de R$ 10,00 até R$ 5.000,00, sem taxas (R$ 0,00).
   - Formas de pagamento: Pix Instantâneo via Mercado Pago (QR Code + Copia e Cola, validade de 15 minutos), Mercado Pago Checkout Pro ou Cartão de Crédito/Débito salvo.
   - NÃO existe pagamento por boleto bancário.

3. TRANSFERÊNCIA DE SALDO:
   - Menu "Transferir" (ou "Transferência").
   - Permite transferir de R$ 1,00 a R$ 5.000,00 sem taxas entre seus próprios passes ou para outro passageiro informando CPF ou Telefone.
   - Pode usar o Saldo do Passe (desbloqueado) ou pagar via Pix / Cartão Mercado Pago.

4. CATRACA QR (EMBARQUE):
   - Botão central "CATRACA" (mobile) ou "Catraca QR" (menu lateral desktop).
   - Gera QR Code dinâmico com token rotativo a cada 15 segundos (prefixo SCB-).
   - Ao confirmar o embarque, o app valida se o passe está desbloqueado e tem saldo suficiente, debita a tarifa correspondente ao tipo de passe, registra a viagem no Extrato e dispara a Recarga Automática se o saldo atingir o limite configurado.

5. RECARGA AUTOMÁTICA:
   - Menu "Auto-Recarga" / "Recarga Automática".
   - Funciona por saldo mínimo (mínimo R$ 10,00) e valor de recarga automática entre R$ 10,00 e R$ 500,00. Dispara automaticamente após embarques quando o saldo atingir ou ficar abaixo do limite.

6. SERVIÇOS DE MOBILIDADE (na tela Início):
   - Plano Família: cadastre até 4 dependentes além do titular (total de 5 pessoas; idade mínima 14 anos).
   - Empréstimo de Saldo: crédito emergencial de R$ 10,00 a R$ 50,00 liberado na hora no passe, com quitação via Pix ou Cartão Mercado Pago.
   - Reserva de Crédito: reserva emergencial de R$ 10,00 a R$ 50,00 com liberação imediata no passe.

7. SEGURANÇA, CONTA E AJUSTES:
   - Bloqueio/Desbloqueio instantâneo de passe: em "Meus Cartões" -> botão "Bloquear" / "Desbloquear". Enquanto bloqueado, novos embarques e transferências ficam impedidos.
   - Extrato completo: acessível pelo botão "Extrato" na tela inicial ou em "Minha Conta", com filtros Todos, Viagens, Recargas e Transf.
   - Modo Escuro, Contas Google/Apple e Inativação de Conta: em "Configurações" (e botão de tema na barra superior/login).
   - Alterar senha e 2FA: em "Segurança & Biometria".
   - Segurança técnica: senhas com hash scrypt, autenticação JWT com RBAC e proteção OWASP.

=== REGRAS IMPORTANTES ===
- Use os dados reais da carteira do usuário fornecidos abaixo (se disponíveis) para responder perguntas personalizadas sobre saldo, viagens restantes, passe bloqueado, recarga automática etc.
- NUNCA peça CPF completo, senha, código CVV ou número completo de cartão bancário do usuário no chat.
- NUNCA invente funcionalidades que não existem no app (como boleto ou atendimento via bot de WhatsApp).
- Se o usuário perguntar algo totalmente fora de transporte, mobilidade urbana ou do aplicativo SmartCard BUS, responda brevemente e redirecione educadamente para como você pode ajudar no SmartCard BUS.`;

function buildUserContextBlock(appContext) {
  if (!appContext || typeof appContext !== 'object') {
    return '\n=== CONTEXTO DA CARTEIRA ATUAL ===\nUsuário não enviou dados da carteira nesta mensagem.';
  }

  const lines = ['\n=== CONTEXTO REAL DA CARTEIRA DO USUÁRIO (SEM DADOS SENSÍVEIS) ==='];
  if (appContext.firstName) {
    lines.push(`- Primeiro nome do passageiro: ${String(appContext.firstName).slice(0, 60)}`);
  }
  if (appContext.currentScreen) {
    lines.push(`- Tela atual no app: ${String(appContext.currentScreen).slice(0, 40)}`);
  }

  if (Array.isArray(appContext.cards) && appContext.cards.length > 0) {
    lines.push(`- Passes cadastrados (${appContext.cards.length}):`);
    for (const c of appContext.cards.slice(0, 8)) {
      const bal = Number(c.balance || 0).toFixed(2).replace('.', ',');
      const status = c.isBlocked ? 'BLOQUEADO' : 'Ativo';
      const activeTag = c.isSelected ? ' [EM USO]' : '';
      const fareInfo =
        c.fare === 0 ? 'Tarifa isenta' : `Tarifa R$ ${Number(c.fare || 4.4).toFixed(2).replace('.', ',')}`;
      const extra =
        typeof c.remainingQuota === 'number'
          ? `, cota restante: ${c.remainingQuota}, validade: ${c.validity || 'N/A'}`
          : '';
      lines.push(
        `  * ${c.title} (${c.type})${activeTag}: saldo R$ ${bal}, ~${c.ridesCount ?? 0} viagens, ${fareInfo}, status: ${status}${extra}`
      );
    }
  } else {
    lines.push('- Passes cadastrados: nenhum passe vinculado ainda.');
  }

  if (appContext.autoRecharge) {
    const ar = appContext.autoRecharge;
    lines.push(
      ar.enabled
        ? `- Recarga Automática: ATIVA (dispara em R$ ${ar.threshold ?? 15}, recarrega R$ ${ar.rechargeAmount ?? 50}).`
        : '- Recarga Automática: desativada.'
    );
  }

  if (typeof appContext.familyMembersCount === 'number') {
    lines.push(`- Plano Família: ${appContext.familyMembersCount} dependente(s) cadastrado(s) de 4 possíveis.`);
  }
  if (appContext.hasActiveLoan) {
    lines.push(
      `- Empréstimo de Saldo ativo: R$ ${Number(appContext.activeLoanAmount || 0).toFixed(2).replace('.', ',')}.`
    );
  }
  if (appContext.hasActiveReserve) {
    lines.push(
      `- Reserva de Crédito ativa: R$ ${Number(appContext.activeReserveAmount || 0).toFixed(2).replace('.', ',')}.`
    );
  }

  if (Array.isArray(appContext.recentTransactions) && appContext.recentTransactions.length > 0) {
    lines.push('- Últimas movimentações:');
    for (const tx of appContext.recentTransactions.slice(0, 5)) {
      const sign = Number(tx.amount) > 0 ? '+' : Number(tx.amount) < 0 ? '-' : '';
      const val = Math.abs(Number(tx.amount || 0)).toFixed(2).replace('.', ',');
      lines.push(`  * ${tx.title} (${tx.type}): ${sign}R$ ${val} (${tx.date || 'Hoje'})`);
    }
  }

  return lines.join('\n');
}

function buildConversationMessages(message, history = [], appContext = null) {
  const systemPrompt = `${SMARTCARD_BUS_KNOWLEDGE}\n${buildUserContextBlock(appContext)}`;
  const messages = [{ role: 'system', content: systemPrompt }];

  if (Array.isArray(history)) {
    for (const item of history.slice(-8)) {
      if (!item || typeof item.content !== 'string') continue;
      const role = item.role === 'assistant' || item.role === 'bot' ? 'assistant' : 'user';
      const content = item.content.trim().slice(0, 1200);
      if (content) {
        messages.push({ role, content });
      }
    }
  }

  messages.push({ role: 'user', content: message.trim() });
  return messages;
}

async function callOpenAiCompatible(url, headers, payload, timeoutMs = 15000) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const err = new Error(`HTTP ${response.status}: ${errText.slice(0, 180)}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== 'string' || !reply.trim()) {
    throw new Error('Resposta vazia do modelo de IA');
  }
  return {
    reply: reply.trim(),
    model: data?.model || payload.model || 'online-ai',
  };
}

async function callGeminiFree(messages, apiKey, timeoutMs = 15000) {
  const systemMsg = messages.find((m) => m.role === 'system')?.content || '';
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemMsg }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 450 },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Gemini HTTP ${response.status}`);
  }

  const data = await response.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof reply !== 'string' || !reply.trim()) {
    throw new Error('Resposta vazia do Gemini');
  }
  return { reply: reply.trim(), model };
}

function buildContextAwareFallback(message, appContext) {
  const lower = String(message || '').toLowerCase();
  const cards = Array.isArray(appContext?.cards) ? appContext.cards : [];
  const activeCard = cards.find((c) => c.isSelected) || cards[0] || null;
  const greeting = appContext?.firstName ? `${appContext.firstName}, ` : '';

  if (lower.includes('saldo') || lower.includes('viage') || lower.includes('quanto')) {
    if (activeCard) {
      const bal = Number(activeCard.balance || 0).toFixed(2).replace('.', ',');
      const ridesLabel =
        activeCard.fare === 0
          ? 'com isenção tarifária'
          : `o que equivale a aproximadamente ${activeCard.ridesCount ?? 0} viagem(ns)`;
      return `${greeting}seu passe em uso (${activeCard.title}) está ${activeCard.isBlocked ? 'BLOQUEADO' : 'ativo'} com saldo de R$ ${bal} (${ridesLabel}). Você pode recarregar a qualquer momento pelo menu "Recarga" via Pix ou Cartão Mercado Pago.`;
    }
    return `${greeting}você ainda não tem um passe vinculado. Acesse "Meus Cartões" para escolher sua modalidade (Comum, Escolar, Universitário, VT, PCD, Idoso ou Especial) e começar a usar.`;
  }

  if (lower.includes('recarga') || lower.includes('pix') || lower.includes('pagar')) {
    return `${greeting}para recarregar, abra a aba "Recarga", escolha um valor entre R$ 10,00 e R$ 5.000,00 (sem taxas) e pague via Pix Instantâneo ou Cartão pelo Mercado Pago. O crédito entra imediatamente após a confirmação.`;
  }

  if (lower.includes('catraca') || lower.includes('qr') || lower.includes('embarc')) {
    if (activeCard?.isBlocked) {
      return `${greeting}atenção: seu passe ${activeCard.title} está bloqueado no momento. Desbloqueie-o em "Meus Cartões" antes de abrir o botão "CATRACA" para gerar o QR Code de embarque.`;
    }
    return `${greeting}toque no botão "CATRACA" (menu inferior) ou "Catraca QR" (menu lateral) para abrir o QR Code dinâmico (atualizado a cada 15s) e confirmar seu embarque.`;
  }

  if (lower.includes('estud') || lower.includes('comprovante') || lower.includes('meia')) {
    return `${greeting}os passes Escolar e Universitário têm meia-tarifa de R$ 2,20 (50% de desconto). Para renovar a validade e a cota mensal, vá em "Meus Cartões" -> "Renovar Comprovante Estudantil" e anexe seu PDF ou imagem.`;
  }

  if (lower.includes('bloquear') || lower.includes('perdi') || lower.includes('roub')) {
    return `${greeting}acesse "Meus Cartões", selecione o passe e toque em "Bloquear". Enquanto bloqueado, nenhum embarque na catraca ou débito de transferência será autorizado.`;
  }

  if (lower.includes('transfer')) {
    return `${greeting}no menu "Transferir" você move valores de R$ 1,00 a R$ 5.000,00 sem taxas entre seus passes ou para outro passageiro (via CPF ou Telefone), usando o saldo do passe ou Mercado Pago.`;
  }

  if (lower.includes('fam') || lower.includes('empr') || lower.includes('reserv')) {
    return `${greeting}na tela Início, em "Serviços de Mobilidade", você acessa o Plano Família (até 4 dependentes + titular), o Empréstimo de Saldo (R$ 10 a R$ 50) e a Reserva de Crédito (R$ 10 a R$ 50).`;
  }

  return `${greeting}posso ajudar com saldo, recargas via Pix/Cartão, transferência, Catraca QR, Recarga Automática, Passe Escolar/Universitário, bloqueio de cartão e Serviços de Mobilidade do SmartCard BUS. Qual dessas opções você precisa agora?`;
}

async function generateAssistantReply({ message, history, appContext }) {
  const messages = buildConversationMessages(message, history, appContext);
  const attempts = [];

  if (process.env.GROQ_API_KEY) {
    attempts.push(async () => {
      const res = await callOpenAiCompatible(
        'https://api.groq.com/openai/v1/chat/completions',
        { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        {
          model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
          messages,
          temperature: 0.4,
          max_tokens: 450,
        }
      );
      return { ...res, provider: 'groq', online: true };
    });
  }

  if (process.env.GEMINI_API_KEY) {
    attempts.push(async () => {
      const res = await callGeminiFree(messages, process.env.GEMINI_API_KEY);
      return { ...res, provider: 'gemini', online: true };
    });
  }

  if (process.env.OPENROUTER_API_KEY) {
    attempts.push(async () => {
      const res = await callOpenAiCompatible(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'HTTP-Referer': process.env.EXPO_PUBLIC_APP_URL || 'https://smartcardbus.vercel.app',
          'X-Title': 'SmartCard BUS Assistant',
        },
        {
          model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free',
          messages,
          temperature: 0.4,
          max_tokens: 450,
        }
      );
      return { ...res, provider: 'openrouter', online: true };
    });
  }

  if (process.env.DISABLE_PUBLIC_AI !== 'true') {
    attempts.push(async () => {
      const headers = {};
      if (process.env.POLLINATIONS_API_KEY) {
        headers.Authorization = `Bearer ${process.env.POLLINATIONS_API_KEY}`;
      }
      const res = await callOpenAiCompatible(
        'https://text.pollinations.ai/openai',
        headers,
        {
          model: process.env.POLLINATIONS_MODEL || 'openai',
          messages,
          temperature: 0.4,
        },
        18000
      );
      return { ...res, provider: 'pollinations', online: true };
    });
  }

  let lastError = null;
  for (const runProvider of attempts) {
    try {
      return await runProvider();
    } catch (err) {
      lastError = err;
      logger.warn({ err: err.message }, '[AI Assistant] Falha no provedor online, tentando próximo');
    }
  }

  const rateLimited = lastError?.status === 402 || lastError?.status === 429;
  const fallbackReply = buildContextAwareFallback(message, appContext);
  return {
    reply: fallbackReply,
    provider: 'smartcard-local-fallback',
    model: 'contextual-rules',
    online: false,
    rateLimited,
  };
}

async function handleAssistantChat(req, res, sendJson, body) {
  const message = String(body?.message || '').trim();
  if (!message || message.length > 1500) {
    throw new ValidationError('Envie uma mensagem entre 1 e 1500 caracteres.', [
      { field: 'message', message: 'Mensagem obrigatória (1 a 1500 caracteres).' },
    ]);
  }

  const result = await generateAssistantReply({
    message,
    history: Array.isArray(body?.history) ? body.history : [],
    appContext: body?.appContext || null,
  });

  return sendJson(res, 200, {
    ok: true,
    reply: result.reply,
    provider: result.provider,
    model: result.model,
    online: result.online,
    rateLimited: Boolean(result.rateLimited),
  });
}

module.exports = {
  handleAssistantChat,
  generateAssistantReply,
  buildConversationMessages,
  buildContextAwareFallback,
};

