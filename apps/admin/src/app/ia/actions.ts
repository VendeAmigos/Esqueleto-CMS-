'use server';

import {
  getStoredAiSettings,
  saveStoredAiSettings,
  maskSecretValue,
  testAiProviderConnection,
  sendTelegramTestMessage,
  type AiProviderKind,
  type BotToneKind,
} from '@esqueleto/core';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/auth';

async function ensureAdminAuthenticated() {
  const cookieStore = cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    throw new Error('Sesión no autorizada. Inicia sesión nuevamente.');
  }
  const session = await verifySessionToken(token);
  if (!session) {
    throw new Error('Sesión expirada o inválida.');
  }
  return session;
}

function resolveSecretInput(incoming: string, existing: string): string {
  const clean = (incoming || '').trim();
  if (!clean || clean === '••••••••' || clean.includes('••••••••')) {
    return existing;
  }
  return clean;
}

export async function saveAiIntegrationsAction(formData: FormData) {
  try {
    await ensureAdminAuthenticated();
    const current = await getStoredAiSettings();

    const rawAiKey = formData.get('aiApiKey')?.toString() || '';
    const rawTelegramToken = formData.get('telegramBotToken')?.toString() || '';
    const rawChatwootBotToken = formData.get('chatwootAgentBotToken')?.toString() || '';
    const clearAiKey = formData.get('clearAiKey') === 'true';
    const clearTelegramToken = formData.get('clearTelegramToken') === 'true';
    const clearChatwootBotToken = formData.get('clearChatwootBotToken') === 'true';

    const finalAiKey = clearAiKey ? '' : resolveSecretInput(rawAiKey, current.aiApiKey);
    const finalTelegramToken = clearTelegramToken
      ? ''
      : resolveSecretInput(rawTelegramToken, current.telegramBotToken);
    const finalChatwootBotToken = clearChatwootBotToken
      ? ''
      : resolveSecretInput(rawChatwootBotToken, current.chatwootAgentBotToken);

    const saved = await saveStoredAiSettings({
      aiProvider: (formData.get('aiProvider')?.toString() || 'gemini') as AiProviderKind,
      aiApiKey: finalAiKey,
      aiModel: formData.get('aiModel')?.toString() || 'gemini-2.5-flash',
      aiBaseUrl: formData.get('aiBaseUrl')?.toString() || '',
      publicBotEnabled: formData.get('publicBotEnabled') === 'true',
      adminCopilotEnabled: formData.get('adminCopilotEnabled') === 'true',
      assistantName: formData.get('assistantName')?.toString() || 'Asistente de la Tienda',
      welcomeMessage: formData.get('welcomeMessage')?.toString() || '',
      botTone: (formData.get('botTone')?.toString() || 'amigable') as BotToneKind,
      businessRules: formData.get('businessRules')?.toString() || '',
      rateLimitPerMinute: Number(formData.get('rateLimitPerMinute')?.toString() || 12),
      chatwootEnabled: formData.get('chatwootEnabled') === 'true',
      chatwootBaseUrl: formData.get('chatwootBaseUrl')?.toString() || '',
      chatwootWebsiteToken: formData.get('chatwootWebsiteToken')?.toString() || '',
      chatwootBotMode: formData.get('chatwootBotMode') === 'true',
      chatwootAgentBotToken: finalChatwootBotToken,
      chatwootWebhookSecret: formData.get('chatwootWebhookSecret')?.toString() || '',
      chatwootFallbackMessage: formData.get('chatwootFallbackMessage')?.toString() || '',
      telegramEnabled: formData.get('telegramEnabled') === 'true',
      telegramBotToken: finalTelegramToken,
      telegramChatId: formData.get('telegramChatId')?.toString() || '',
      telegramNotifyPending: formData.get('telegramNotifyPending') === 'true',
      sellerWhatsappPhone: formData.get('sellerWhatsappPhone')?.toString() || '',
    });

    revalidatePath('/ia');
    revalidatePath('/');

    return {
      success: true,
      hasAiKey: saved.hasAiKey,
      hasTelegramToken: saved.hasTelegramToken,
      hasChatwootBotToken: saved.hasChatwootBotToken,
      aiApiKeyMasked: maskSecretValue(saved.aiApiKey),
      telegramBotTokenMasked: maskSecretValue(saved.telegramBotToken),
      chatwootAgentBotTokenMasked: maskSecretValue(saved.chatwootAgentBotToken),
      chatwootWebhookSecret: saved.chatwootWebhookSecret,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || 'No se pudo guardar la configuración de IA y Telegram.',
    };
  }
}

export async function testAiConnectionAction(params: {
  aiProvider: AiProviderKind;
  aiApiKey: string;
  aiModel: string;
  aiBaseUrl: string;
}) {
  try {
    await ensureAdminAuthenticated();
    const current = await getStoredAiSettings();
    const effectiveKey = resolveSecretInput(params.aiApiKey, current.aiApiKey);
    const res = await testAiProviderConnection({
      provider: params.aiProvider,
      apiKey: effectiveKey,
      model: params.aiModel,
      baseUrl: params.aiBaseUrl,
    });
    return res;
  } catch (error: any) {
    return {
      ok: false,
      message: 'Error probando IA.',
      error: error?.message || 'Error inesperado',
    };
  }
}

export async function testTelegramConnectionAction(params: {
  telegramBotToken: string;
  telegramChatId: string;
}) {
  try {
    await ensureAdminAuthenticated();
    const current = await getStoredAiSettings();
    const effectiveToken = resolveSecretInput(params.telegramBotToken, current.telegramBotToken);
    const effectiveChatId = (params.telegramChatId || current.telegramChatId || '').trim();
    return await sendTelegramTestMessage({
      botToken: effectiveToken,
      chatId: effectiveChatId,
    });
  } catch (error: any) {
    return {
      ok: false,
      error: error?.message || 'Error enviando mensaje de prueba a Telegram.',
    };
  }
}
