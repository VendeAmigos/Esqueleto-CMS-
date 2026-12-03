import type { APIRoute } from 'astro';
import { getStoredAiSettings, handleChatwootAgentBotWebhook } from '@esqueleto/core';

export const POST: APIRoute = async ({ request, url }) => {
  try {
    const payload = await request.json().catch(() => null);
    const providedSecret =
      url.searchParams.get('secret') || request.headers.get('x-chatwoot-bot-secret');

    const result = await handleChatwootAgentBotWebhook({
      payload,
      providedSecret,
      storefrontOrigin: url.origin,
    });

    return new Response(JSON.stringify(result), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    console.error('Error en /api/ai/chatwoot-webhook:', error);
    return new Response(
      JSON.stringify({ ok: false, error: error?.message || 'Error interno en webhook Chatwoot' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const GET: APIRoute = async () => {
  const cfg = await getStoredAiSettings();
  return new Response(
    JSON.stringify({
      status: 'active',
      service: 'Chatwoot Agent Bot Webhook',
      botModeEnabled: Boolean(cfg.chatwootEnabled && cfg.chatwootBotMode),
      configured: Boolean(cfg.chatwootBaseUrl && cfg.hasChatwootBotToken),
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
};
