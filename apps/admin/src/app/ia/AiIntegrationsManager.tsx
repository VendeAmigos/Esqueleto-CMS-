'use client';

import React, { useState, useTransition } from 'react';
import {
  saveAiIntegrationsAction,
  testAiConnectionAction,
  testTelegramConnectionAction,
} from './actions';

export type AiProviderChoice = 'gemini' | 'openai' | 'groq' | 'custom';
export type BotToneChoice = 'amigable' | 'profesional' | 'breve';

export interface AiManagerInitialConfig {
  aiProvider: AiProviderChoice;
  aiModel: string;
  aiBaseUrl: string;
  hasAiKey: boolean;
  aiApiKeyMasked: string;
  publicBotEnabled: boolean;
  adminCopilotEnabled: boolean;
  assistantName: string;
  welcomeMessage: string;
  botTone: BotToneChoice;
  businessRules: string;
  rateLimitPerMinute: number;
  chatwootEnabled: boolean;
  chatwootBaseUrl: string;
  chatwootWebsiteToken: string;
  chatwootBotMode: boolean;
  hasChatwootBotToken: boolean;
  chatwootAgentBotTokenMasked: string;
  chatwootWebhookSecret: string;
  chatwootFallbackMessage: string;
  storefrontBaseUrl: string;
  telegramEnabled: boolean;
  hasTelegramToken: boolean;
  telegramBotTokenMasked: string;
  telegramChatId: string;
  telegramNotifyPending: boolean;
  sellerWhatsappPhone: string;
  source: 'cms' | 'env' | 'default';
  updatedAt?: string;
}

const PROVIDER_META: Record<
  AiProviderChoice,
  { label: string; defaultModel: string; models: string[]; placeholderKey: string; defaultBaseUrl: string }
> = {
  gemini: {
    label: 'Google Gemini API (Recomendado)',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
    placeholderKey: 'AIzaSy...',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  openai: {
    label: 'OpenAI (ChatGPT API)',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    placeholderKey: 'sk-proj-...',
    defaultBaseUrl: 'https://api.openai.com/v1',
  },
  groq: {
    label: 'Groq (Llama ultra-rápido)',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    placeholderKey: 'gsk_...',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
  },
  custom: {
    label: 'URL Personalizada (Ollama / OpenRouter)',
    defaultModel: 'llama3.2',
    models: ['llama3.2', 'qwen2.5:7b', 'openai/gpt-4o-mini'],
    placeholderKey: 'Opcional según servidor local',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
  },
};

export default function AiIntegrationsManager({
  initialConfig,
}: {
  initialConfig: AiManagerInitialConfig;
}) {
  const [aiProvider, setAiProvider] = useState<AiProviderChoice>(initialConfig.aiProvider);
  const [aiModel, setAiModel] = useState(initialConfig.aiModel || 'gemini-2.5-flash');
  const [aiBaseUrl, setAiBaseUrl] = useState(initialConfig.aiBaseUrl);
  const [aiApiKey, setAiApiKey] = useState(initialConfig.hasAiKey ? '••••••••' : '');
  const [showAiKey, setShowAiKey] = useState(false);

  const [publicBotEnabled, setPublicBotEnabled] = useState(initialConfig.publicBotEnabled);
  const [adminCopilotEnabled, setAdminCopilotEnabled] = useState(initialConfig.adminCopilotEnabled);
  const [assistantName, setAssistantName] = useState(initialConfig.assistantName);
  const [welcomeMessage, setWelcomeMessage] = useState(initialConfig.welcomeMessage);
  const [botTone, setBotTone] = useState<BotToneChoice>(initialConfig.botTone);
  const [businessRules, setBusinessRules] = useState(initialConfig.businessRules);
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState(String(initialConfig.rateLimitPerMinute || 12));

  const [telegramEnabled, setTelegramEnabled] = useState(initialConfig.telegramEnabled);
  const [telegramBotToken, setTelegramBotToken] = useState(
    initialConfig.hasTelegramToken ? '••••••••' : ''
  );
  const [showTelegramToken, setShowTelegramToken] = useState(false);
  const [telegramChatId, setTelegramChatId] = useState(initialConfig.telegramChatId);
  const [telegramNotifyPending, setTelegramNotifyPending] = useState(initialConfig.telegramNotifyPending);
  const [sellerWhatsappPhone, setSellerWhatsappPhone] = useState(initialConfig.sellerWhatsappPhone);

  const [chatwootEnabled, setChatwootEnabled] = useState(initialConfig.chatwootEnabled);
  const [chatwootBaseUrl, setChatwootBaseUrl] = useState(initialConfig.chatwootBaseUrl);
  const [chatwootWebsiteToken, setChatwootWebsiteToken] = useState(initialConfig.chatwootWebsiteToken);
  const [chatwootBotMode, setChatwootBotMode] = useState(initialConfig.chatwootBotMode);
  const [chatwootAgentBotToken, setChatwootAgentBotToken] = useState(
    initialConfig.hasChatwootBotToken ? '••••••••' : ''
  );
  const [showChatwootBotToken, setShowChatwootBotToken] = useState(false);
  const [chatwootWebhookSecret, setChatwootWebhookSecret] = useState(
    initialConfig.chatwootWebhookSecret
  );
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [chatwootFallbackMessage, setChatwootFallbackMessage] = useState(
    initialConfig.chatwootFallbackMessage
  );

  const [showGuide, setShowGuide] = useState(true);
  const [isSaving, startSaveTransition] = useTransition();
  const [isTestingAi, startTestAiTransition] = useTransition();
  const [isTestingTg, startTestTgTransition] = useTransition();

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [aiTestMsg, setAiTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tgTestMsg, setTgTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleProviderChange = (next: AiProviderChoice) => {
    setAiProvider(next);
    setAiModel(PROVIDER_META[next].defaultModel);
    if (next !== 'custom') {
      setAiBaseUrl('');
    } else if (!aiBaseUrl) {
      setAiBaseUrl(PROVIDER_META.custom.defaultBaseUrl);
    }
  };

  const handleTestAi = () => {
    setAiTestMsg(null);
    startTestAiTransition(async () => {
      const res = await testAiConnectionAction({
        aiProvider,
        aiApiKey,
        aiModel,
        aiBaseUrl,
      });
      setAiTestMsg({
        ok: Boolean(res.ok),
        text: res.ok ? res.message : res.error || res.message,
      });
    });
  };

  const handleTestTelegram = () => {
    setTgTestMsg(null);
    startTestTgTransition(async () => {
      const res = await testTelegramConnectionAction({
        telegramBotToken,
        telegramChatId,
      });
      setTgTestMsg({
        ok: Boolean(res.ok),
        text: res.ok
          ? '¡Mensaje de prueba enviado a Telegram! Revisa tu chat o grupo.'
          : res.error || 'No se pudo enviar la prueba a Telegram.',
      });
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const formData = new FormData();
    formData.set('aiProvider', aiProvider);
    formData.set('aiApiKey', aiApiKey);
    formData.set('aiModel', aiModel);
    formData.set('aiBaseUrl', aiBaseUrl);
    formData.set('publicBotEnabled', String(publicBotEnabled));
    formData.set('adminCopilotEnabled', String(adminCopilotEnabled));
    formData.set('assistantName', assistantName);
    formData.set('welcomeMessage', welcomeMessage);
    formData.set('botTone', botTone);
    formData.set('businessRules', businessRules);
    formData.set('rateLimitPerMinute', rateLimitPerMinute);
    formData.set('chatwootEnabled', String(chatwootEnabled));
    formData.set('chatwootBaseUrl', chatwootBaseUrl);
    formData.set('chatwootWebsiteToken', chatwootWebsiteToken);
    formData.set('chatwootBotMode', String(chatwootBotMode));
    formData.set('chatwootAgentBotToken', chatwootAgentBotToken);
    formData.set('chatwootWebhookSecret', chatwootWebhookSecret);
    formData.set('chatwootFallbackMessage', chatwootFallbackMessage);
    formData.set('telegramEnabled', String(telegramEnabled));
    formData.set('telegramBotToken', telegramBotToken);
    formData.set('telegramChatId', telegramChatId);
    formData.set('telegramNotifyPending', String(telegramNotifyPending));
    formData.set('sellerWhatsappPhone', sellerWhatsappPhone);

    startSaveTransition(async () => {
      const res = await saveAiIntegrationsAction(formData);
      if (res.success) {
        setFeedback({
          type: 'success',
          message: 'Configuración de IA, Telegram y Chatwoot guardada y activa en toda la tienda.',
        });
        if (aiApiKey && aiApiKey !== '••••••••') {
          setAiApiKey('••••••••');
          setShowAiKey(false);
        }
        if (telegramBotToken && telegramBotToken !== '••••••••') {
          setTelegramBotToken('••••••••');
          setShowTelegramToken(false);
        }
        if (chatwootAgentBotToken && chatwootAgentBotToken !== '••••••••') {
          setChatwootAgentBotToken('••••••••');
          setShowChatwootBotToken(false);
        }
        if (typeof res.chatwootWebhookSecret === 'string') {
          setChatwootWebhookSecret(res.chatwootWebhookSecret);
        }
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'No se pudo guardar la configuración.',
        });
      }
    });
  };

  return (
    <div className="space-y-8">
      {/* Banner superior de estado */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-gray-900">
              Estado de Automatizaciones e IA
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-800">
              {initialConfig.source === 'cms'
                ? 'Guardado en CMS'
                : initialConfig.source === 'env'
                  ? 'Leído de .env'
                  : 'Pendiente de configurar'}
            </span>
          </div>
          <p className="text-sm text-gray-600">
            Bot Cliente: <strong>{publicBotEnabled ? 'Activo en Tienda' : 'Pausado'}</strong> &bull;
            Copiloto Admin: <strong>{adminCopilotEnabled ? 'Activo (esquina inferior derecha)' : 'Pausado'}</strong> &bull;
            Alertas Telegram: <strong>{telegramEnabled ? 'Activas' : 'Pausadas'}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowGuide((v) => !v)}
          className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 transition shrink-0"
        >
          {showGuide ? 'Ocultar Guía Rápida' : 'Ver Guía de Llaves y Chat ID'}
        </button>
      </div>

      {/* Guía rápida colapsable */}
      {showGuide && (
        <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="bg-gray-900 text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                Configuración Reutilizable sin SSH
              </span>
              <h3 className="text-base font-bold mt-0.5">
                Cómo obtener tus llaves en 3 pasos (Gemini API, Telegram sin romper Chatwoot y Chatwoot Web)
              </h3>
            </div>
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition"
            >
              Sacar API Key Gratis en Google AI Studio &rarr;
            </a>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs text-gray-600 leading-relaxed">
            <div className="rounded-xl border border-gray-200 p-4 bg-gray-50/70 space-y-2">
              <h4 className="font-bold text-sm text-gray-900">1. API Key de Google Gemini</h4>
              <p>
                Nota: tu suscripción web de <em>Gemini Pro</em> es aparte. Entra a{' '}
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-700 font-semibold underline"
                >
                  aistudio.google.com
                </a>{' '}
                y crea una clave gratuita para probar <code>gemini-2.5-flash</code>. Cualquier cliente futuro también puede elegir OpenAI o Groq aquí mismo.
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 p-4 bg-gray-50/70 space-y-2">
              <h4 className="font-bold text-sm text-gray-900">2. Telegram + Bot en Chatwoot</h4>
              <p>
                Puedes usar el mismo Bot Token conectado a Chatwoot porque esta tienda solo llama a{' '}
                <code>sendMessage</code> (<strong>nunca</strong> usa <code>getUpdates</code> ni modifica webhooks). Obtén tu{' '}
                <strong>Chat ID numérico</strong> escribiendo a <code>@userinfobot</code> (no uses tu número telefónico) y presiona <code>/start</code> en tu bot.
              </p>
            </div>

            <div className="rounded-xl border border-gray-200 p-4 bg-gray-50/70 space-y-2">
              <h4 className="font-bold text-sm text-gray-900">3. Traspaso Humano a Chatwoot</h4>
              <p>
                Cuando un comprador pregunte algo muy específico fuera del catálogo o políticas, el Bot de la tienda mostrará un botón para abrir{' '}
                <strong>Chatwoot</strong> con tu equipo humano pegando aquí tu URL de Chatwoot y el <em>Website Token</em>.
              </p>
            </div>
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Bloque 1: Inteligencia Artificial */}
        <fieldset className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 md:p-8 space-y-6">
          <legend className="sr-only">Configuración del motor de Inteligencia Artificial</legend>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                1. Motor de IA Multi-Proveedor (Bot Tienda &amp; Copiloto Admin)
              </h3>
              <p className="text-sm text-gray-500">
                El proveedor y API Key se guardan solo en servidor; ni el navegador público ni los compradores los ven.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="aiProvider" className="block text-sm font-semibold text-gray-700">
                Proveedor de IA
              </label>
              <select
                id="aiProvider"
                name="aiProvider"
                value={aiProvider}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderChoice)}
                className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
              >
                {Object.entries(PROVIDER_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="aiModel" className="block text-sm font-semibold text-gray-700">
                Modelo
              </label>
              <input
                id="aiModel"
                name="aiModel"
                type="text"
                list="ai-model-suggestions"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                placeholder={PROVIDER_META[aiProvider].defaultModel}
              />
              <datalist id="ai-model-suggestions">
                {PROVIDER_META[aiProvider].models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="aiApiKey" className="block text-sm font-semibold text-gray-700">
                API Key {initialConfig.hasAiKey && <span className="text-xs text-emerald-700">(Guardada)</span>}
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="aiApiKey"
                  name="aiApiKey"
                  type={showAiKey ? 'text' : 'password'}
                  value={aiApiKey}
                  onChange={(e) => setAiApiKey(e.target.value)}
                  autoComplete="new-password"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                  placeholder={PROVIDER_META[aiProvider].placeholderKey}
                />
                <button
                  type="button"
                  aria-pressed={showAiKey}
                  aria-label={showAiKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                  onClick={() => setShowAiKey((v) => !v)}
                  className="px-3.5 py-2.5 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-gray-700 shrink-0"
                >
                  {showAiKey ? 'Ocultar' : 'Ver'}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="aiBaseUrl" className="block text-sm font-semibold text-gray-700">
                Base URL {aiProvider !== 'custom' && <span className="text-xs text-gray-400">(Opcional)</span>}
              </label>
              <input
                id="aiBaseUrl"
                name="aiBaseUrl"
                type="url"
                value={aiBaseUrl}
                onChange={(e) => setAiBaseUrl(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                placeholder={PROVIDER_META[aiProvider].defaultBaseUrl}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTestAi}
              disabled={isTestingAi}
              className="px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold transition disabled:opacity-50"
            >
              {isTestingAi ? 'Probando IA...' : 'Probar Conexión con IA'}
            </button>

            {aiTestMsg && (
              <p
                role="status"
                aria-live="polite"
                className={`text-xs font-semibold ${aiTestMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}
              >
                {aiTestMsg.text}
              </p>
            )}
          </div>

          {/* Interruptores y personalización por cliente */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
            <label className="flex items-start gap-3 p-4 rounded-xl border border-gray-200 bg-gray-50/70 cursor-pointer">
              <input
                id="publicBotEnabled"
                type="checkbox"
                checked={publicBotEnabled}
                onChange={(e) => setPublicBotEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
              />
              <div>
                <span className="block text-sm font-bold text-gray-900">
                  Activar Asistente Público en Tienda
                </span>
                <span className="block text-xs text-gray-500">
                  Muestra la burbuja de atención en el Storefront usando únicamente productos, precios y políticas reales.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-4 rounded-xl border border-gray-200 bg-gray-50/70 cursor-pointer">
              <input
                id="adminCopilotEnabled"
                type="checkbox"
                checked={adminCopilotEnabled}
                onChange={(e) => setAdminCopilotEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
              />
              <div>
                <span className="block text-sm font-bold text-gray-900">
                  Activar Burbuja Copiloto en Panel Admin
                </span>
                <span className="block text-xs text-gray-500">
                  Esquina inferior derecha del CMS: resúmenes de venta, ajustes de inventario y alta de productos con confirmación.
                </span>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label htmlFor="assistantName" className="block text-sm font-semibold text-gray-700">
                Nombre del Asistente Público
              </label>
              <input
                id="assistantName"
                name="assistantName"
                type="text"
                value={assistantName}
                onChange={(e) => setAssistantName(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="botTone" className="block text-sm font-semibold text-gray-700">
                Tono de Respuesta
              </label>
              <select
                id="botTone"
                name="botTone"
                value={botTone}
                onChange={(e) => setBotTone(e.target.value as BotToneChoice)}
                className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
              >
                <option value="amigable">Amigable y cercano</option>
                <option value="profesional">Profesional y formal</option>
                <option value="breve">Breve y directo</option>
              </select>
            </div>

            <div>
              <label htmlFor="rateLimitPerMinute" className="block text-sm font-semibold text-gray-700">
                Límite Anti-Spam (msgs / min por IP)
              </label>
              <input
                id="rateLimitPerMinute"
                name="rateLimitPerMinute"
                type="number"
                min={2}
                max={120}
                value={rateLimitPerMinute}
                onChange={(e) => setRateLimitPerMinute(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="welcomeMessage" className="block text-sm font-semibold text-gray-700">
                Saludo Inicial del Bot en Tienda
              </label>
              <input
                id="welcomeMessage"
                name="welcomeMessage"
                type="text"
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="businessRules" className="block text-sm font-semibold text-gray-700">
                Reglas / Preguntas Frecuentes Extra del Negocio
              </label>
              <textarea
                id="businessRules"
                name="businessRules"
                rows={2}
                value={businessRules}
                onChange={(e) => setBusinessRules(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
                placeholder="Ej. Entregas locales viernes y sábados; pedidos personalizados tardan 5 días hábiles."
              />
            </div>
          </div>
        </fieldset>

        {/* Bloque 2: Telegram al Propietario */}
        <fieldset className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 md:p-8 space-y-5">
          <legend className="sr-only">Notificaciones de órdenes por Telegram al vendedor</legend>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                2. Bot de Telegram para Alertas de Venta al Propietario
              </h3>
              <p className="text-sm text-gray-500">
                Envía orden, productos, WhatsApp del comprador y enlace directo a Google Maps. Compatible con tu Bot Token general en Chatwoot.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer shrink-0">
              <input
                id="telegramEnabled"
                type="checkbox"
                checked={telegramEnabled}
                onChange={(e) => setTelegramEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
              />
              <span className="text-xs font-bold text-gray-900">Activar Telegram</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="telegramBotToken" className="block text-sm font-semibold text-gray-700">
                Telegram Bot Token {initialConfig.hasTelegramToken && <span className="text-xs text-emerald-700">(Guardado)</span>}
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="telegramBotToken"
                  name="telegramBotToken"
                  type={showTelegramToken ? 'text' : 'password'}
                  value={telegramBotToken}
                  onChange={(e) => setTelegramBotToken(e.target.value)}
                  autoComplete="new-password"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                  placeholder="1234567890:AAH..."
                />
                <button
                  type="button"
                  aria-pressed={showTelegramToken}
                  aria-label={showTelegramToken ? 'Ocultar Bot Token' : 'Mostrar Bot Token'}
                  onClick={() => setShowTelegramToken((v) => !v)}
                  className="px-3.5 py-2.5 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-gray-700 shrink-0"
                >
                  {showTelegramToken ? 'Ocultar' : 'Ver'}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="telegramChatId" className="block text-sm font-semibold text-gray-700">
                Chat ID Numérico del Propietario o Grupo
              </label>
              <input
                id="telegramChatId"
                name="telegramChatId"
                type="text"
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                aria-describedby="chatid-help"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                placeholder="Ej. 123456789 o -1001234567890"
              />
              <span id="chatid-help" className="block mt-1 text-[11px] text-gray-500">
                Consíguelo con <code>@userinfobot</code> en Telegram (no pongas número de celular).
              </span>
            </div>

            <div>
              <label htmlFor="sellerWhatsappPhone" className="block text-sm font-semibold text-gray-700">
                Teléfono WhatsApp del Vendedor (Referencia)
              </label>
              <input
                id="sellerWhatsappPhone"
                name="sellerWhatsappPhone"
                type="tel"
                inputMode="numeric"
                value={sellerWhatsappPhone}
                onChange={(e) => setSellerWhatsappPhone(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
                placeholder="Ej. 5512345678"
              />
            </div>

            <div className="flex items-center">
              <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-gray-200 bg-gray-50/70 w-full cursor-pointer">
                <input
                  id="telegramNotifyPending"
                  type="checkbox"
                  checked={telegramNotifyPending}
                  onChange={(e) => setTelegramNotifyPending(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
                />
                <div>
                  <span className="block text-xs font-bold text-gray-900">
                    Notificar también órdenes pendientes de pago
                  </span>
                  <span className="block text-[11px] text-gray-500">
                    Envía alerta cuando creen el checkout (<code>pending</code>) y otro aviso al confirmarse el pago (<code>paid</code>).
                  </span>
                </div>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTestTelegram}
              disabled={isTestingTg}
              className="px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold transition disabled:opacity-50"
            >
              {isTestingTg ? 'Enviando...' : 'Enviar Mensaje de Prueba a Telegram'}
            </button>

            {tgTestMsg && (
              <p
                role="status"
                aria-live="polite"
                className={`text-xs font-semibold ${tgTestMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}
              >
                {tgTestMsg.text}
              </p>
            )}
          </div>
        </fieldset>

        {/* Bloque 3: Handoff Humano con Chatwoot */}
        <fieldset className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 md:p-8 space-y-5">
          <legend className="sr-only">Integración Chatwoot para atención humana</legend>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                3. Chatwoot (Atención Humana desde el Bot de Tienda)
              </h3>
              <p className="text-sm text-gray-500">
                Cuando el comprador pregunte algo específico fuera del catálogo, podrá abrir Chatwoot en un clic sin cargar scripts innecesarios al inicio.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer shrink-0">
              <input
                id="chatwootEnabled"
                type="checkbox"
                checked={chatwootEnabled}
                onChange={(e) => setChatwootEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
              />
              <span className="text-xs font-bold text-gray-900">Activar Chatwoot</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="chatwootBaseUrl" className="block text-sm font-semibold text-gray-700">
                URL Base de tu Chatwoot
              </label>
              <input
                id="chatwootBaseUrl"
                name="chatwootBaseUrl"
                type="url"
                value={chatwootBaseUrl}
                onChange={(e) => setChatwootBaseUrl(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                placeholder="https://chat.tudominio.com"
              />
            </div>

            <div>
              <label htmlFor="chatwootWebsiteToken" className="block text-sm font-semibold text-gray-700">
                Website Token del Inbox Web
              </label>
              <input
                id="chatwootWebsiteToken"
                name="chatwootWebsiteToken"
                type="text"
                value={chatwootWebsiteToken}
                onChange={(e) => setChatwootWebsiteToken(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-mono text-gray-900 focus:border-black focus:outline-none"
                placeholder="Token de tu inbox web en Chatwoot"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="chatwootFallbackMessage" className="block text-sm font-semibold text-gray-700">
                Texto del botón/aviso al pasar con humano
              </label>
              <input
                id="chatwootFallbackMessage"
                name="chatwootFallbackMessage"
                type="text"
                value={chatwootFallbackMessage}
                onChange={(e) => setChatwootFallbackMessage(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:border-black focus:outline-none"
              />
            </div>

            {/* Modo Chatwoot Agent Bot: todos los chats y respuestas del bot quedan registrados y administrables en Chatwoot */}
            <div className="md:col-span-2 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 space-y-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  id="chatwootBotMode"
                  type="checkbox"
                  checked={chatwootBotMode}
                  onChange={(e) => setChatwootBotMode(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
                />
                <div>
                  <span className="block text-sm font-bold text-gray-900">
                    Monitorear y administrar todos los chats desde Chatwoot (Modo Agent Bot — Recomendado)
                  </span>
                  <span className="block text-xs text-gray-600 mt-0.5">
                    La tienda mostrará una sola burbuja (la nativa de Chatwoot). Cada mensaje del cliente y cada respuesta de tu IA aparecerán en vivo en tu bandeja de Chatwoot (<code>Pending</code>). Cuando pidas tomar el control o respondas como humano (<code>Open</code>), el bot se detiene automáticamente.
                  </span>
                </div>
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-indigo-200/70">
                <div>
                  <label htmlFor="chatwootAgentBotToken" className="block text-xs font-bold text-gray-800">
                    Agent Bot Access Token{' '}
                    {initialConfig.hasChatwootBotToken && (
                      <span className="text-emerald-700">(Guardado)</span>
                    )}
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      id="chatwootAgentBotToken"
                      name="chatwootAgentBotToken"
                      type={showChatwootBotToken ? 'text' : 'password'}
                      value={chatwootAgentBotToken}
                      onChange={(e) => setChatwootAgentBotToken(e.target.value)}
                      autoComplete="new-password"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="block w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-mono text-gray-900 focus:border-black focus:outline-none"
                      placeholder="Token generado en Chatwoot > Settings > Bots"
                    />
                    <button
                      type="button"
                      aria-pressed={showChatwootBotToken}
                      aria-label={showChatwootBotToken ? 'Ocultar Bot Token de Chatwoot' : 'Mostrar Bot Token de Chatwoot'}
                      onClick={() => setShowChatwootBotToken((v) => !v)}
                      className="px-3 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-100 text-xs font-semibold text-gray-700 shrink-0"
                    >
                      {showChatwootBotToken ? 'Ocultar' : 'Ver'}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="chatwootWebhookSecret" className="block text-xs font-bold text-gray-800">
                    Secreto de Webhook (Opcional — se autogenera al guardar)
                  </label>
                  <input
                    id="chatwootWebhookSecret"
                    name="chatwootWebhookSecret"
                    type="text"
                    value={chatwootWebhookSecret}
                    onChange={(e) => setChatwootWebhookSecret(e.target.value)}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-mono text-gray-900 focus:border-black focus:outline-none"
                    placeholder="Se genera automáticamente al guardar"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200 bg-white p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-800">
                    URL de Outgoing Webhook para pegar en Chatwoot (Settings &rarr; Bots):
                  </span>
                  <div className="flex items-center gap-2">
                    <span role="status" aria-live="polite" className="text-[11px] font-semibold text-emerald-700">
                      {copiedWebhook ? '¡URL copiada!' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const webhookUrl = `${initialConfig.storefrontBaseUrl}/api/ai/chatwoot-webhook${
                          chatwootWebhookSecret
                            ? `?secret=${encodeURIComponent(chatwootWebhookSecret)}`
                            : ''
                        }`;
                        void navigator.clipboard?.writeText(webhookUrl);
                        setCopiedWebhook(true);
                        setTimeout(() => setCopiedWebhook(false), 2500);
                      }}
                      className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
                    >
                      Copiar URL
                    </button>
                  </div>
                </div>
                <code className="block w-full overflow-x-auto rounded-lg bg-gray-900 text-emerald-300 px-3 py-2 text-[11px] select-all">
                  {`${initialConfig.storefrontBaseUrl}/api/ai/chatwoot-webhook${
                    chatwootWebhookSecret
                      ? `?secret=${encodeURIComponent(chatwootWebhookSecret)}`
                      : ''
                  }`}
                </code>
                <ol className="list-decimal list-inside text-[11px] text-gray-600 space-y-0.5 pt-1">
                  <li>Activa esta casilla y guarda primero para generar el secreto automático en la URL.</li>
                  <li>En Chatwoot entra a <strong>Settings &rarr; Bots &rarr; Add Bot</strong>, pega la URL de arriba en <strong>Outgoing URL</strong> y copia el <strong>Access Token</strong> del bot aquí.</li>
                  <li>En Chatwoot ve a <strong>Inboxes &rarr; tu inbox Website &rarr; Bot Configuration</strong> y asigna ese bot.</li>
                </ol>
              </div>
            </div>
          </div>
        </fieldset>

        {/* Barra de Guardado */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
          <div className="min-w-0 flex-1">
            {feedback && (
              <p
                role="status"
                aria-live="polite"
                className={`text-sm font-semibold ${
                  feedback.type === 'success' ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {feedback.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-3 rounded-xl bg-black hover:bg-gray-800 text-white text-sm font-bold shadow-sm transition disabled:opacity-50"
          >
            {isSaving ? 'Guardando configuración...' : 'Guardar Toda la Configuración'}
          </button>
        </div>
      </form>
    </div>
  );
}
