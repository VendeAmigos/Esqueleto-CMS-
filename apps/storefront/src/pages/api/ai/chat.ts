import type { APIRoute } from 'astro';
import {
  ChatMessageInputSchema,
  checkPublicAiRateLimit,
  getStoredAiSettings,
  runPublicStorefrontChat,
  type ChatMessageInput,
} from '@esqueleto/core';

function extractClientIp(request: Request, clientAddress?: string): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return clientAddress || 'anonymous';
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  try {
    const aiSettings = await getStoredAiSettings();
    if (!aiSettings.publicBotEnabled) {
      return new Response(
        JSON.stringify({
          error: 'El asistente de IA no está habilitado en este momento.',
          suggestHumanHandoff: Boolean(aiSettings.chatwootEnabled),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const clientIp = extractClientIp(request, clientAddress);
    const allowed = checkPublicAiRateLimit(
      `public-chat:${clientIp}`,
      aiSettings.rateLimitPerMinute || 12
    );

    if (!allowed) {
      return new Response(
        JSON.stringify({
          error:
            'Has enviado muchos mensajes en poco tiempo. Espera unos segundos o continúa con un asesor humano.',
          suggestHumanHandoff: Boolean(aiSettings.chatwootEnabled),
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const body = await request.json().catch(() => null);
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const parsedMessages: ChatMessageInput[] = [];

    for (const item of rawMessages.slice(-14)) {
      const parsed = ChatMessageInputSchema.safeParse(item);
      if (parsed.success) {
        parsedMessages.push(parsed.data);
      }
    }

    if (parsedMessages.length === 0 || parsedMessages[parsedMessages.length - 1]?.role !== 'user') {
      return new Response(
        JSON.stringify({ error: 'Escribe un mensaje válido para comenzar.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const result = await runPublicStorefrontChat({ messages: parsedMessages });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    console.error('Error en /api/ai/chat:', error);
    return new Response(
      JSON.stringify({
        reply:
          'No pude procesar tu consulta en este momento. Si gustas, puedes continuar directamente con una persona de nuestro equipo.',
        suggestHumanHandoff: true,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
