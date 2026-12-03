import { getStoredAiSettings } from './aiStore';
import {
  getStoredOrderById,
  getStoredSiteSettings,
  markOrderTelegramNotified,
} from './categoriesStore';
import { formatMoney } from './theme';

function escapeTelegramHtml(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeMxWhatsappDigits(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `52${digits}`;
  return digits;
}

export async function callTelegramSendMessage(params: {
  botToken: string;
  chatId: string;
  text: string;
}): Promise<{ ok: boolean; error?: string }> {
  const token = params.botToken.trim();
  const chatId = params.chatId.trim();

  if (!token || !token.includes(':')) {
    return {
      ok: false,
      error: 'El Bot Token de Telegram es inválido (debe tener formato 123456:ABC...).',
    };
  }
  if (!chatId) {
    return {
      ok: false,
      error: 'Falta el Chat ID numérico del propietario o grupo en Telegram.',
    };
  }

  // IMPORTANTE: Se usa exclusivamente sendMessage (NUNCA getUpdates ni setWebhook)
  // para convivir sin conflictos con el webhook activo de Chatwoot.
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: params.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(12000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      error_code?: number;
    };

    if (!res.ok || !data.ok) {
      const desc = data.description || `HTTP ${res.status}`;
      if (desc.toLowerCase().includes('chat not found') || desc.toLowerCase().includes('bot was blocked')) {
        return {
          ok: false,
          error:
            `Telegram respondió "${desc}". Asegúrate de NO usar tu número de teléfono como Chat ID; obtén tu ID numérico con @userinfobot y presiona /start en tu bot (o agrégalo al grupo).`,
        };
      }
      if (desc.toLowerCase().includes('unauthorized')) {
        return {
          ok: false,
          error: 'Telegram rechazó el Bot Token (Unauthorized). Revisa que esté completo.',
        };
      }
      return { ok: false, error: `Error de Telegram: ${desc}` };
    }

    return { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: `No se pudo contactar a Telegram: ${err?.message || 'Error de red'}`,
    };
  }
}

export async function sendTelegramTestMessage(params: {
  botToken: string;
  chatId: string;
  storeName?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const siteSettings = await getStoredSiteSettings().catch(() => null);
  const store = escapeTelegramHtml(params.storeName || siteSettings?.siteName || 'LUNNA DE COCO');
  const nowStr = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });

  const text = [
    `✅ <b>CONEXIÓN VERIFICADA — ${store}</b>`,
    `<i>Prueba de notificaciones de pedidos (compatible con webhook de Chatwoot).</i>`,
    ``,
    `🛍️ <b>Ejemplo de pedido:</b> 1x Print Fine Art (Tamaño A4)`,
    `💰 <b>Total simulado:</b> $240.00 MXN`,
    `📍 <b>Destino prueba:</b> Av. Universidad #100, Col. Centro, Aguascalientes`,
    `🕒 ${escapeTelegramHtml(nowStr)}`,
  ].join('\n');

  return callTelegramSendMessage({
    botToken: params.botToken,
    chatId: params.chatId,
    text,
  });
}

export async function notifyOrderToTelegram(params: {
  orderId: string;
  isDemo?: boolean;
  forceResend?: boolean;
}): Promise<{ sent: boolean; reason?: string; error?: string }> {
  try {
    const [cfg, order, site] = await Promise.all([
      getStoredAiSettings(),
      getStoredOrderById(params.orderId),
      getStoredSiteSettings(),
    ]);

    if (!cfg.telegramEnabled || !cfg.telegramBotToken || !cfg.telegramChatId) {
      return { sent: false, reason: 'NOT_CONFIGURED' };
    }
    if (!order) {
      return { sent: false, reason: 'ORDER_NOT_FOUND' };
    }

    const status = (order.status || 'pending') as 'pending' | 'paid' | 'shipped' | 'cancelled';

    if (status === 'pending' && !cfg.telegramNotifyPending && !params.forceResend) {
      return { sent: false, reason: 'PENDING_DISABLED' };
    }

    if (!params.forceResend && order.telegramNotifiedStatus === status) {
      return { sent: false, reason: 'ALREADY_NOTIFIED' };
    }

    const header =
      status === 'paid' || status === 'shipped'
        ? params.isDemo
          ? `🧪 <b>VENTA DEMO REGISTRADA — ${escapeTelegramHtml(site.siteName)}</b>`
          : `✅ <b>NUEVA VENTA PAGADA — ${escapeTelegramHtml(site.siteName)}</b>`
        : status === 'cancelled'
          ? `❌ <b>ORDEN CANCELADA — ${escapeTelegramHtml(site.siteName)}</b>`
          : `⏳ <b>NUEVA ORDEN (PENDIENTE DE PAGO) — ${escapeTelegramHtml(site.siteName)}</b>`;

    const currencyCode = site.currencyCode || 'MXN';
    const totalFormatted = formatMoney(order.total || 0, currencyCode, site.currencyLocale);

    const lines: string[] = [
      header,
      `🆔 <b>Orden:</b> <code>#${escapeTelegramHtml(order.id.slice(0, 8))}</code>`,
      `💰 <b>Total:</b> <b>${escapeTelegramHtml(totalFormatted)}</b>`,
    ];

    if (order.discountCode && (order.discountAmount || 0) > 0) {
      const discFormatted = formatMoney(order.discountAmount, currencyCode, site.currencyLocale);
      lines.push(
        `🎟️ <b>Cupón:</b> ${escapeTelegramHtml(order.discountCode)} (-${escapeTelegramHtml(discFormatted)})`
      );
    }

    lines.push(``, `📦 <b>Productos:</b>`);
    if (order.itemsSummary) {
      for (const part of order.itemsSummary.split('|').map((s) => s.trim()).filter(Boolean)) {
        lines.push(`• ${escapeTelegramHtml(part)}`);
      }
    } else {
      lines.push(`• Sin resumen de artículos`);
    }

    lines.push(``, `👤 <b>Cliente:</b> ${escapeTelegramHtml(order.customerName || 'Sin nombre')}`);
    const waDigits = normalizeMxWhatsappDigits(order.customerPhone);
    if (order.customerPhone) {
      lines.push(
        `📱 <b>Tel/WhatsApp:</b> <a href="https://wa.me/${waDigits}">${escapeTelegramHtml(order.customerPhone)}</a>`
      );
    }
    if (order.customerEmail) {
      lines.push(`✉️ <b>Correo:</b> ${escapeTelegramHtml(order.customerEmail)}`);
    }

    lines.push(``);
    if (order.locationSource === 'pickup') {
      lines.push(
        `🏪 <b>Entrega:</b> Recoger en tienda (${escapeTelegramHtml(order.shippingStreet || 'Sucursal')})`
      );
      if (order.shippingReferences) {
        lines.push(`📝 <b>Notas:</b> ${escapeTelegramHtml(order.shippingReferences)}`);
      }
    } else {
      const streetLine = [
        order.shippingStreet,
        order.shippingExtNumber ? `#${order.shippingExtNumber}` : '',
        order.shippingIntNumber ? `Int. ${order.shippingIntNumber}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      const cityLine = [
        order.shippingNeighborhood ? `Col. ${order.shippingNeighborhood}` : '',
        order.shippingMunicipality || order.shippingCity || '',
        order.shippingState || '',
        order.shippingZip ? `CP ${order.shippingZip}` : '',
      ]
        .filter(Boolean)
        .join(', ');

      lines.push(`🚚 <b>Enviar a domicilio:</b>`);
      if (streetLine) lines.push(escapeTelegramHtml(streetLine));
      if (cityLine) lines.push(escapeTelegramHtml(cityLine));
      if (order.shippingReferences) {
        lines.push(`📝 <b>Referencias:</b> ${escapeTelegramHtml(order.shippingReferences)}`);
      }

      if (order.shippingLat != null && order.shippingLng != null) {
        const mapsUrl = `https://maps.google.com/?q=${order.shippingLat},${order.shippingLng}`;
        lines.push(`📍 <a href="${mapsUrl}">Abrir ubicación exacta en Google Maps</a>`);
      } else if (streetLine || order.shippingZip) {
        const query = encodeURIComponent([streetLine, cityLine, 'México'].filter(Boolean).join(', '));
        lines.push(`📍 <a href="https://www.google.com/maps/search/?api=1&query=${query}">Buscar dirección en Google Maps</a>`);
      }
    }

    const sendRes = await callTelegramSendMessage({
      botToken: cfg.telegramBotToken,
      chatId: cfg.telegramChatId,
      text: lines.join('\n'),
    });

    if (!sendRes.ok) {
      console.warn(`Aviso Telegram orden ${order.id}:`, sendRes.error);
      return { sent: false, reason: 'API_ERROR', error: sendRes.error };
    }

    if (status === 'pending' || status === 'paid' || status === 'shipped') {
      await markOrderTelegramNotified(order.id, status);
    }

    return { sent: true };
  } catch (err: any) {
    console.error('Error inesperado enviando notificación Telegram:', err);
    return { sent: false, reason: 'UNEXPECTED', error: err?.message || 'Error interno' };
  }
}
