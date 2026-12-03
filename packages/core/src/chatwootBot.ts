import crypto from 'node:crypto';
import { getStoredAiSettings } from './aiStore';
import {
  checkPublicAiRateLimit,
  runPublicStorefrontChat,
  stripMarkdownFormatting,
  type ChatMessageInput,
} from './aiEngine';

const MAX_PROCESSED_IDS = 600;
const MAX_CACHED_CONVERSATIONS = 250;

const processedMessageIds = new Set<string>();
const conversationHistory = new Map<string, ChatMessageInput[]>();

function rememberMessageId(id: string): boolean {
  if (!id) return true;
  if (processedMessageIds.has(id)) return false;
  if (processedMessageIds.size >= MAX_PROCESSED_IDS) {
    const oldest = processedMessageIds.values().next().value;
    if (oldest) processedMessageIds.delete(oldest);
  }
  processedMessageIds.add(id);
  return true;
}

function getCachedHistory(convKey: string): ChatMessageInput[] {
  return conversationHistory.get(convKey) || [];
}

function saveCachedHistory(convKey: string, history: ChatMessageInput[]): void {
  if (conversationHistory.size >= MAX_CACHED_CONVERSATIONS && !conversationHistory.has(convKey)) {
    const oldestKey = conversationHistory.keys().next().value;
    if (oldestKey) conversationHistory.delete(oldestKey);
  }
  conversationHistory.set(convKey, history.slice(-12));
}

function timingSafeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function chatwootApiFetch(params: {
  baseUrl: string;
  token: string;
  path: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
}): Promise<{ ok: boolean; status: number; data: any }> {
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const url = `${cleanBase}${params.path}`;
  try {
    const res = await fetch(url, {
      method: params.method || 'POST',
      headers: {
        'Content-Type': 'application/json',
        api_access_token: params.token,
      },
      ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
      signal: AbortSignal.timeout(params.timeoutMs || 12000),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    console.warn(`Chatwoot API error (${params.path}):`, err?.message || err);
    return { ok: false, status: 0, data: null };
  }
}

async function fetchRemoteHistoryFallback(params: {
  baseUrl: string;
  token: string;
  accountId: string | number;
  conversationId: string | number;
}): Promise<ChatMessageInput[]> {
  const res = await chatwootApiFetch({
    baseUrl: params.baseUrl,
    token: params.token,
    path: `/api/v1/accounts/${encodeURIComponent(String(params.accountId))}/conversations/${encodeURIComponent(String(params.conversationId))}/messages`,
    method: 'GET',
    timeoutMs: 5000,
  });

  if (!res.ok || !Array.isArray(res.data?.payload)) return [];

  const history: ChatMessageInput[] = [];
  for (const item of res.data.payload.slice(-12)) {
    if (!item || item.private) continue;
    const text = typeof item.content === 'string' ? item.content.trim() : '';
    if (!text) continue;
    const isIncoming = item.message_type === 'incoming' || item.message_type === 0;
    const isOutgoing = item.message_type === 'outgoing' || item.message_type === 1;
    if (isIncoming) {
      history.push({ role: 'user', content: text.slice(0, 1800) });
    } else if (isOutgoing) {
      history.push({ role: 'assistant', content: text.slice(0, 1800) });
    }
  }
  return history.slice(-10);
}

export interface ChatwootWebhookResult {
  ok: boolean;
  status: number;
  replied?: boolean;
  handedOff?: boolean;
  skipped?: string;
  error?: string;
}

/**
 * Procesa webhooks de un Agent Bot de Chatwoot (`message_created`),
 * responde usando el catálogo vivo en texto plano sin Markdown y escala a humano (`status: open`)
 * cuando el cliente necesita atención específica. Si un humano abre la conversación (`status !== pending`),
 * el bot permanece en silencio automáticamente.
 */
export async function handleChatwootAgentBotWebhook(params: {
  payload: any;
  providedSecret?: string | null;
  storefrontOrigin?: string;
}): Promise<ChatwootWebhookResult> {
  const cfg = await getStoredAiSettings();

  if (cfg.chatwootWebhookSecret) {
    const incoming = (params.providedSecret || '').trim();
    if (!incoming || !timingSafeCompare(incoming, cfg.chatwootWebhookSecret)) {
      return { ok: false, status: 401, error: 'Webhook secret inválido.' };
    }
  }

  if (!cfg.chatwootEnabled || !cfg.chatwootBotMode) {
    return { ok: true, status: 200, skipped: 'chatwoot_bot_mode_disabled' };
  }

  if (!cfg.chatwootBaseUrl || !cfg.chatwootAgentBotToken) {
    return { ok: true, status: 200, skipped: 'chatwoot_bot_credentials_missing' };
  }

  const body = params.payload;
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Payload JSON inválido.' };
  }

  // Solo reaccionar a mensajes nuevos creados por un visitante/contacto
  if (body.event !== 'message_created') {
    return { ok: true, status: 200, skipped: `event:${String(body.event || 'unknown')}` };
  }

  if (body.private === true) {
    return { ok: true, status: 200, skipped: 'private_note' };
  }

  const isIncoming = body.message_type === 'incoming' || body.message_type === 0;
  if (!isIncoming) {
    return { ok: true, status: 200, skipped: 'not_incoming' };
  }

  const senderType = String(body.sender?.type || '').toLowerCase();
  if (senderType === 'user' || senderType === 'agent_bot') {
    return { ok: true, status: 200, skipped: `sender:${senderType}` };
  }

  const conversation = body.conversation || {};
  const convId = conversation.id;
  const accountId = body.account?.id ?? conversation.account_id;
  const convStatus = String(conversation.status || '').toLowerCase();

  if (!convId || !accountId) {
    return { ok: true, status: 200, skipped: 'missing_ids' };
  }

  // Clave de control humano: Chatwoot asigna 'pending' al Agent Bot.
  // Si el propietario/agente abre o toma el chat ('open', 'resolved', 'snoozed'), el bot no interrumpe.
  if (convStatus && convStatus !== 'pending') {
    return { ok: true, status: 200, skipped: `status:${convStatus}` };
  }

  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (!content) {
    return { ok: true, status: 200, skipped: 'empty_content' };
  }

  const messageId = body.id != null ? `${accountId}:${convId}:${body.id}` : '';
  if (messageId && !rememberMessageId(messageId)) {
    return { ok: true, status: 200, skipped: 'duplicate_message' };
  }

  const convKey = `${accountId}:${convId}`;
  const allowed = checkPublicAiRateLimit(
    `chatwoot:${convKey}`,
    Math.max(cfg.rateLimitPerMinute || 12, 6)
  );
  if (!allowed) {
    return { ok: true, status: 200, skipped: 'rate_limited' };
  }

  // Reconstruir historial de la conversación (caché en memoria o fallback remoto)
  let history = getCachedHistory(convKey);
  if (history.length === 0) {
    history = await fetchRemoteHistoryFallback({
      baseUrl: cfg.chatwootBaseUrl,
      token: cfg.chatwootAgentBotToken,
      accountId,
      conversationId: convId,
    });
  }

  const lastMsg = history[history.length - 1];
  const messagesToRun: ChatMessageInput[] =
    lastMsg && lastMsg.role === 'user' && lastMsg.content === content
      ? [...history]
      : [...history, { role: 'user', content: content.slice(0, 1800) }];

  const basePath = `/api/v1/accounts/${encodeURIComponent(String(accountId))}/conversations/${encodeURIComponent(String(convId))}`;

  // Indicador "escribiendo..." en Chatwoot (mejor esfuerzo)
  void chatwootApiFetch({
    baseUrl: cfg.chatwootBaseUrl,
    token: cfg.chatwootAgentBotToken,
    path: `${basePath}/toggle_typing_status`,
    body: { typing_status: 'on' },
    timeoutMs: 4000,
  });

  const resolvedStorefrontUrl = (
    process.env.PUBLIC_STOREFRONT_URL ||
    params.storefrontOrigin ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  let replyText = '';
  let suggestHumanHandoff = false;

  try {
    const aiRes = await runPublicStorefrontChat({
      messages: messagesToRun.slice(-10),
      productBaseUrl: resolvedStorefrontUrl || undefined,
      allowViaChatwootWebhook: true,
    });
    replyText = stripMarkdownFormatting(aiRes.reply);
    suggestHumanHandoff = Boolean(aiRes.suggestHumanHandoff);
  } catch (err: any) {
    console.error('Error ejecutando IA para webhook de Chatwoot:', err);
    replyText = stripMarkdownFormatting(
      'En este momento no pude consultar esa información automáticamente. Ya transfiero tu mensaje a una persona de nuestro equipo para ayudarte.'
    );
    suggestHumanHandoff = true;
  } finally {
    void chatwootApiFetch({
      baseUrl: cfg.chatwootBaseUrl,
      token: cfg.chatwootAgentBotToken,
      path: `${basePath}/toggle_typing_status`,
      body: { typing_status: 'off' },
      timeoutMs: 4000,
    });
  }

  if (!replyText) {
    return { ok: true, status: 200, skipped: 'empty_ai_reply' };
  }

  const postRes = await chatwootApiFetch({
    baseUrl: cfg.chatwootBaseUrl,
    token: cfg.chatwootAgentBotToken,
    path: `${basePath}/messages`,
    body: {
      content: replyText,
      message_type: 'outgoing',
      private: false,
    },
  });

  if (!postRes.ok) {
    console.error('Chatwoot rechazó respuesta del Agent Bot:', postRes.status, postRes.data);
    return {
      ok: false,
      status: 502,
      error: `Chatwoot respondió HTTP ${postRes.status} al enviar respuesta del bot.`,
    };
  }

  saveCachedHistory(convKey, [
    ...messagesToRun,
    { role: 'assistant', content: replyText },
  ]);

  let handedOff = false;
  if (suggestHumanHandoff) {
    const toggleRes = await chatwootApiFetch({
      baseUrl: cfg.chatwootBaseUrl,
      token: cfg.chatwootAgentBotToken,
      path: `${basePath}/toggle_status`,
      body: { status: 'open' },
    });
    handedOff = toggleRes.ok;
  }

  return {
    ok: true,
    status: 200,
    replied: true,
    handedOff,
  };
}
