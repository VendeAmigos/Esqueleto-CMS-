import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import {
  ChatMessageInputSchema,
  executeAdminCopilotAction,
  getStoredAiSettings,
  runAdminCopilotChat,
  type ChatMessageInput,
} from '@esqueleto/core';
import {
  SESSION_COOKIE_NAME,
  verifyCredentials,
  verifySessionToken,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function isAuthorizedAdmin(req: NextRequest): Promise<boolean> {
  const sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (sessionToken) {
    const verified = await verifySessionToken(sessionToken);
    if (verified) return true;
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Basic ')) {
    try {
      const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf-8');
      const idx = decoded.indexOf(':');
      if (idx > 0) {
        const user = decoded.slice(0, idx);
        const pass = decoded.slice(idx + 1);
        return await verifyCredentials(user, pass);
      }
    } catch {
      return false;
    }
  }

  return false;
}

export async function POST(req: NextRequest) {
  try {
    if (!(await isAuthorizedAdmin(req))) {
      return NextResponse.json(
        { error: 'Sesión administrativa no válida. Recarga e inicia sesión nuevamente.' },
        { status: 401 }
      );
    }

    const aiCfg = await getStoredAiSettings();
    if (!aiCfg.adminCopilotEnabled) {
      return NextResponse.json(
        { error: 'El Copiloto Admin está desactivado en IA, Telegram & Chat (/ia).' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);

    // 1. Confirmación explícita de una acción preparada por el Copiloto
    if (body?.confirmAction) {
      const execRes = await executeAdminCopilotAction(body.confirmAction);
      revalidatePath('/');
      revalidatePath('/productos');
      revalidatePath('/ordenes');
      revalidatePath('/categorias');
      return NextResponse.json(execRes, { status: execRes.success ? 200 : 400 });
    }

    // 2. Turno normal de conversación con herramientas en vivo
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const parsedMessages: ChatMessageInput[] = [];
    for (const item of rawMessages.slice(-14)) {
      const parsed = ChatMessageInputSchema.safeParse(item);
      if (parsed.success) {
        parsedMessages.push(parsed.data);
      }
    }

    if (parsedMessages.length === 0 || parsedMessages[parsedMessages.length - 1]?.role !== 'user') {
      return NextResponse.json(
        { error: 'Envía una pregunta o instrucción válida.' },
        { status: 400 }
      );
    }

    const copilotResponse = await runAdminCopilotChat({ messages: parsedMessages });
    return NextResponse.json(copilotResponse, { status: 200 });
  } catch (error: any) {
    console.error('Error en /api/ai/admin-chat:', error);
    return NextResponse.json(
      { error: error?.message || 'No se pudo conectar con el proveedor de IA configurado en /ia.' },
      { status: 500 }
    );
  }
}
