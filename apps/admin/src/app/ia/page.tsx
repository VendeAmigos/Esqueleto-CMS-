import {
  getStoredAiSettings,
  maskSecretValue,
} from '@esqueleto/core';
import AiIntegrationsManager from './AiIntegrationsManager';

export const dynamic = 'force-dynamic';

export default async function IaIntegrationsPage() {
  const cfg = await getStoredAiSettings();

  const initialProps = {
    aiProvider: cfg.aiProvider,
    aiModel: cfg.aiModel,
    aiBaseUrl: cfg.aiBaseUrl,
    hasAiKey: cfg.hasAiKey,
    aiApiKeyMasked: maskSecretValue(cfg.aiApiKey),
    publicBotEnabled: cfg.publicBotEnabled,
    adminCopilotEnabled: cfg.adminCopilotEnabled,
    assistantName: cfg.assistantName,
    welcomeMessage: cfg.welcomeMessage,
    botTone: cfg.botTone,
    businessRules: cfg.businessRules,
    rateLimitPerMinute: cfg.rateLimitPerMinute,
    chatwootEnabled: cfg.chatwootEnabled,
    chatwootBaseUrl: cfg.chatwootBaseUrl,
    chatwootWebsiteToken: cfg.chatwootWebsiteToken,
    chatwootFallbackMessage: cfg.chatwootFallbackMessage,
    telegramEnabled: cfg.telegramEnabled,
    hasTelegramToken: cfg.hasTelegramToken,
    telegramBotTokenMasked: maskSecretValue(cfg.telegramBotToken),
    telegramChatId: cfg.telegramChatId,
    telegramNotifyPending: cfg.telegramNotifyPending,
    sellerWhatsappPhone: cfg.sellerWhatsappPhone,
    source: cfg.source,
    updatedAt: cfg.updatedAt,
  };

  return (
    <main className="min-h-screen p-4 sm:p-6 md:p-8 max-w-6xl mx-auto">
      <div className="border-b border-gray-200 pb-5 mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-md">
            Automatización &bull; Multi-Cliente Plug &amp; Play
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-gray-900 mt-2">
            Bots de IA, Telegram y Chatwoot
          </h1>
          <p className="mt-2 text-sm text-gray-500 max-w-3xl">
            Conecta tus propias credenciales de Inteligencia Artificial, alertas automáticas de órdenes por Telegram y soporte humano en Chatwoot sin modificar código ni tocar el servidor.
          </p>
        </div>
      </div>

      <AiIntegrationsManager initialConfig={initialProps} />
    </main>
  );
}
