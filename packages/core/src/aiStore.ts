import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { resolveCmsDataDir } from './cmsDataDir';
import { db, isDatabaseAvailable, markDatabaseOffline, ensureSchema, eq } from './index';
import { aiSettings, type AiSettings } from './schema';

export type AiProviderKind = 'gemini' | 'openai' | 'groq' | 'custom';
export type BotToneKind = 'amigable' | 'profesional' | 'breve';

export interface StoredAiConfig {
  id: string;
  aiProvider: AiProviderKind;
  aiApiKey: string;
  aiModel: string;
  aiBaseUrl: string;
  publicBotEnabled: boolean;
  adminCopilotEnabled: boolean;
  assistantName: string;
  welcomeMessage: string;
  botTone: BotToneKind;
  businessRules: string;
  rateLimitPerMinute: number;
  chatwootEnabled: boolean;
  chatwootBaseUrl: string;
  chatwootWebsiteToken: string;
  chatwootBotMode: boolean;
  chatwootAgentBotToken: string;
  chatwootWebhookSecret: string;
  chatwootFallbackMessage: string;
  telegramEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  telegramNotifyPending: boolean;
  sellerWhatsappPhone: string;
  source: 'cms' | 'env' | 'default';
  hasAiKey: boolean;
  hasTelegramToken: boolean;
  hasChatwootBotToken: boolean;
  updatedAt?: string;
}

export interface PublicStorefrontBotConfig {
  publicBotEnabled: boolean;
  assistantName: string;
  welcomeMessage: string;
  botTone: BotToneKind;
  chatwootEnabled: boolean;
  chatwootBotMode: boolean;
  chatwootBaseUrl: string;
  chatwootWebsiteToken: string;
  chatwootFallbackMessage: string;
}

export const AI_PROVIDER_DEFAULTS: Record<
  AiProviderKind,
  { label: string; defaultModel: string; suggestedModels: string[]; baseUrl: string }
> = {
  gemini: {
    label: 'Google Gemini (Recomendado)',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  openai: {
    label: 'OpenAI (ChatGPT API)',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    baseUrl: 'https://api.openai.com/v1',
  },
  groq: {
    label: 'Groq (Llama ultra-rápido)',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    baseUrl: 'https://api.groq.com/openai/v1',
  },
  custom: {
    label: 'URL Personalizada (Ollama / OpenRouter)',
    defaultModel: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5:7b', 'openai/gpt-4o-mini'],
    baseUrl: 'http://127.0.0.1:11434/v1',
  },
};

export const saveAiSettingsSchema = z.object({
  aiProvider: z.enum(['gemini', 'openai', 'groq', 'custom']).default('gemini'),
  aiApiKey: z.string().max(400).default(''),
  aiModel: z.string().trim().min(1).max(120).default('gemini-2.5-flash'),
  aiBaseUrl: z.string().trim().max(300).default(''),
  publicBotEnabled: z.boolean().default(false),
  adminCopilotEnabled: z.boolean().default(true),
  assistantName: z.string().trim().min(1).max(60).default('Asistente de la Tienda'),
  welcomeMessage: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .default('¡Hola! Puedo ayudarte con precios, catálogo, envíos y dudas sobre la tienda.'),
  botTone: z.enum(['amigable', 'profesional', 'breve']).default('amigable'),
  businessRules: z.string().max(4000).default(''),
  rateLimitPerMinute: z.coerce.number().int().min(2).max(120).default(12),
  chatwootEnabled: z.boolean().default(false),
  chatwootBaseUrl: z.string().trim().max(300).default(''),
  chatwootWebsiteToken: z.string().trim().max(200).default(''),
  chatwootBotMode: z.boolean().default(false),
  chatwootAgentBotToken: z.string().max(300).default(''),
  chatwootWebhookSecret: z.string().trim().max(120).default(''),
  chatwootFallbackMessage: z
    .string()
    .trim()
    .max(300)
    .default('¿Necesitas atención más específica? Conecta con nuestro equipo humano en Chatwoot.'),
  telegramEnabled: z.boolean().default(false),
  telegramBotToken: z.string().max(300).default(''),
  telegramChatId: z.string().trim().max(80).default(''),
  telegramNotifyPending: z.boolean().default(true),
  sellerWhatsappPhone: z.string().trim().max(30).default(''),
});

export function maskSecretValue(secret: string): string {
  const s = (secret || '').trim();
  if (!s || s.length < 10) return s ? '••••••••' : '';
  return `${s.slice(0, 6)}••••••••${s.slice(-4)}`;
}

function getAiSettingsFilePath(): string {
  return path.join(resolveCmsDataDir(), 'ai-settings.json');
}

function readLocalAiSettings(): Partial<AiSettings> | null {
  const filePath = getAiSettingsFilePath();
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (err) {
    console.warn('Error leyendo ai-settings.json local:', err);
  }
  return null;
}

function writeLocalAiSettings(data: Partial<AiSettings>): void {
  const filePath = getAiSettingsFilePath();
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Error guardando ai-settings.json local:', err);
  }
}

function normalizeProvider(raw: unknown): AiProviderKind {
  if (raw === 'openai' || raw === 'groq' || raw === 'custom') return raw;
  return 'gemini';
}

function normalizeTone(raw: unknown): BotToneKind {
  if (raw === 'profesional' || raw === 'breve') return raw;
  return 'amigable';
}

function sanitizeHttpUrl(raw: string): string {
  const clean = (raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

export async function getStoredAiSettings(): Promise<StoredAiConfig> {
  let dbRecord: AiSettings | null = null;
  const localRecord = readLocalAiSettings();

  if (await isDatabaseAvailable()) {
    try {
      await ensureSchema();
      const rows = await db
        .select()
        .from(aiSettings)
        .where(eq(aiSettings.id, 'default'))
        .limit(1)
        .execute();
      if (rows && rows.length > 0) {
        dbRecord = rows[0];
      }
    } catch {
      markDatabaseOffline();
    }
  }

  const cms = dbRecord || localRecord;

  const envProvider = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const envApiKey = (process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  const envModel = (process.env.AI_MODEL || '').trim();
  const envBaseUrl = (process.env.AI_BASE_URL || '').trim();
  const envTelegramToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const envTelegramChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  const envChatwootUrl = (process.env.CHATWOOT_BASE_URL || '').trim();
  const envChatwootToken = (process.env.CHATWOOT_WEBSITE_TOKEN || '').trim();
  const envChatwootAgentBotToken = (process.env.CHATWOOT_AGENT_BOT_TOKEN || '').trim();
  const envChatwootWebhookSecret = (process.env.CHATWOOT_WEBHOOK_SECRET || '').trim();

  const aiProvider = normalizeProvider(cms?.aiProvider || envProvider || 'gemini');
  const aiApiKey = ((cms?.aiApiKey ?? '') || envApiKey).trim();
  const aiModel = ((cms?.aiModel ?? '') || envModel || AI_PROVIDER_DEFAULTS[aiProvider].defaultModel).trim();
  const aiBaseUrl = sanitizeHttpUrl((cms?.aiBaseUrl ?? '') || envBaseUrl);

  const telegramBotToken = ((cms?.telegramBotToken ?? '') || envTelegramToken).trim();
  const telegramChatId = ((cms?.telegramChatId ?? '') || envTelegramChatId).trim();
  const chatwootBaseUrl = sanitizeHttpUrl((cms?.chatwootBaseUrl ?? '') || envChatwootUrl);
  const chatwootWebsiteToken = ((cms?.chatwootWebsiteToken ?? '') || envChatwootToken).trim();
  const chatwootAgentBotToken = ((cms?.chatwootAgentBotToken ?? '') || envChatwootAgentBotToken).trim();
  const chatwootWebhookSecret = ((cms?.chatwootWebhookSecret ?? '') || envChatwootWebhookSecret).trim();

  const hasAiKey = Boolean(aiApiKey.length > 8 || (aiProvider === 'custom' && aiBaseUrl));
  const hasTelegramToken = Boolean(telegramBotToken.length > 15 && telegramBotToken.includes(':'));
  const hasChatwootBotToken = Boolean(chatwootAgentBotToken.length > 8);

  const source: 'cms' | 'env' | 'default' = dbRecord || localRecord
    ? 'cms'
    : envApiKey || envTelegramToken || envChatwootToken || envChatwootAgentBotToken
      ? 'env'
      : 'default';

  return {
    id: 'default',
    aiProvider,
    aiApiKey,
    aiModel,
    aiBaseUrl,
    publicBotEnabled: Boolean(cms?.publicBotEnabled ?? false),
    adminCopilotEnabled: Boolean(cms?.adminCopilotEnabled ?? true),
    assistantName: (cms?.assistantName || 'Asistente de la Tienda').trim(),
    welcomeMessage: (
      cms?.welcomeMessage ||
      '¡Hola! Puedo ayudarte con precios, catálogo, envíos y dudas sobre la tienda.'
    ).trim(),
    botTone: normalizeTone(cms?.botTone),
    businessRules: (cms?.businessRules || '').trim(),
    rateLimitPerMinute: Math.max(2, Math.min(120, Number(cms?.rateLimitPerMinute || 12))),
    chatwootEnabled: Boolean(cms?.chatwootEnabled ?? false),
    chatwootBaseUrl,
    chatwootWebsiteToken,
    chatwootBotMode: Boolean(cms?.chatwootBotMode ?? false),
    chatwootAgentBotToken,
    chatwootWebhookSecret,
    chatwootFallbackMessage: (
      cms?.chatwootFallbackMessage ||
      '¿Necesitas atención más específica? Conecta con nuestro equipo humano en Chatwoot.'
    ).trim(),
    telegramEnabled: Boolean(cms?.telegramEnabled ?? (hasTelegramToken && Boolean(telegramChatId))),
    telegramBotToken,
    telegramChatId,
    telegramNotifyPending: cms?.telegramNotifyPending !== undefined ? Boolean(cms.telegramNotifyPending) : true,
    sellerWhatsappPhone: (cms?.sellerWhatsappPhone || '').replace(/[^\d+]/g, '').slice(0, 20),
    source,
    hasAiKey,
    hasTelegramToken,
    hasChatwootBotToken,
    updatedAt: cms?.updatedAt ? new Date(cms.updatedAt).toISOString() : undefined,
  };
}

export async function saveStoredAiSettings(
  rawInput: z.input<typeof saveAiSettingsSchema>
): Promise<StoredAiConfig> {
  const input = saveAiSettingsSchema.parse(rawInput);

  const webhookSecret =
    input.chatwootWebhookSecret.trim() ||
    (input.chatwootBotMode ? crypto.randomBytes(16).toString('hex') : '');

  const recordToSave: Partial<AiSettings> = {
    id: 'default',
    aiProvider: input.aiProvider,
    aiApiKey: input.aiApiKey.trim(),
    aiModel: input.aiModel.trim() || AI_PROVIDER_DEFAULTS[input.aiProvider].defaultModel,
    aiBaseUrl: sanitizeHttpUrl(input.aiBaseUrl),
    publicBotEnabled: input.publicBotEnabled,
    adminCopilotEnabled: input.adminCopilotEnabled,
    assistantName: input.assistantName,
    welcomeMessage: input.welcomeMessage,
    botTone: input.botTone,
    businessRules: input.businessRules.trim(),
    rateLimitPerMinute: input.rateLimitPerMinute,
    chatwootEnabled: input.chatwootEnabled,
    chatwootBaseUrl: sanitizeHttpUrl(input.chatwootBaseUrl),
    chatwootWebsiteToken: input.chatwootWebsiteToken.trim(),
    chatwootBotMode: input.chatwootBotMode,
    chatwootAgentBotToken: input.chatwootAgentBotToken.trim(),
    chatwootWebhookSecret: webhookSecret,
    chatwootFallbackMessage: input.chatwootFallbackMessage,
    telegramEnabled: input.telegramEnabled,
    telegramBotToken: input.telegramBotToken.trim(),
    telegramChatId: input.telegramChatId.trim(),
    telegramNotifyPending: input.telegramNotifyPending,
    sellerWhatsappPhone: input.sellerWhatsappPhone.replace(/[^\d+]/g, '').slice(0, 20),
    updatedAt: new Date(),
  };

  writeLocalAiSettings(recordToSave);

  if (await isDatabaseAvailable()) {
    try {
      await ensureSchema();
      const existing = await db
        .select({ id: aiSettings.id })
        .from(aiSettings)
        .where(eq(aiSettings.id, 'default'))
        .limit(1)
        .execute();

      const dbValues = {
        aiProvider: recordToSave.aiProvider!,
        aiApiKey: recordToSave.aiApiKey || null,
        aiModel: recordToSave.aiModel!,
        aiBaseUrl: recordToSave.aiBaseUrl || null,
        publicBotEnabled: Boolean(recordToSave.publicBotEnabled),
        adminCopilotEnabled: Boolean(recordToSave.adminCopilotEnabled),
        assistantName: recordToSave.assistantName!,
        welcomeMessage: recordToSave.welcomeMessage!,
        botTone: recordToSave.botTone!,
        businessRules: recordToSave.businessRules || null,
        rateLimitPerMinute: Number(recordToSave.rateLimitPerMinute || 12),
        chatwootEnabled: Boolean(recordToSave.chatwootEnabled),
        chatwootBaseUrl: recordToSave.chatwootBaseUrl || null,
        chatwootWebsiteToken: recordToSave.chatwootWebsiteToken || null,
        chatwootBotMode: Boolean(recordToSave.chatwootBotMode),
        chatwootAgentBotToken: recordToSave.chatwootAgentBotToken || null,
        chatwootWebhookSecret: recordToSave.chatwootWebhookSecret || null,
        chatwootFallbackMessage: recordToSave.chatwootFallbackMessage!,
        telegramEnabled: Boolean(recordToSave.telegramEnabled),
        telegramBotToken: recordToSave.telegramBotToken || null,
        telegramChatId: recordToSave.telegramChatId || null,
        telegramNotifyPending: Boolean(recordToSave.telegramNotifyPending),
        sellerWhatsappPhone: recordToSave.sellerWhatsappPhone || null,
        updatedAt: new Date(),
      };

      if (existing.length > 0) {
        await db.update(aiSettings).set(dbValues).where(eq(aiSettings.id, 'default'));
      } else {
        await db.insert(aiSettings).values({ id: 'default', ...dbValues });
      }
    } catch (err) {
      markDatabaseOffline();
      console.warn('Aviso guardando ai_settings en PostgreSQL, persistido en store local:', err);
    }
  }

  return getStoredAiSettings();
}

/**
 * Devuelve únicamente la configuración pública segura para el navegador del cliente (SIN API Keys ni tokens).
 */
export async function getPublicStorefrontBotConfig(): Promise<PublicStorefrontBotConfig> {
  const cfg = await getStoredAiSettings();
  const chatwootReady = Boolean(cfg.chatwootEnabled && cfg.chatwootBaseUrl && cfg.chatwootWebsiteToken);
  return {
    publicBotEnabled: Boolean(cfg.publicBotEnabled && cfg.hasAiKey),
    assistantName: cfg.assistantName,
    welcomeMessage: cfg.welcomeMessage,
    botTone: cfg.botTone,
    chatwootEnabled: chatwootReady,
    chatwootBotMode: Boolean(cfg.chatwootBotMode && chatwootReady),
    chatwootBaseUrl: cfg.chatwootBaseUrl,
    chatwootWebsiteToken: cfg.chatwootWebsiteToken,
    chatwootFallbackMessage: cfg.chatwootFallbackMessage,
  };
}
