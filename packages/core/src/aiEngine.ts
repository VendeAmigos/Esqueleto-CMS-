import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AI_PROVIDER_DEFAULTS,
  getStoredAiSettings,
  type AiProviderKind,
} from './aiStore';
import {
  createStoredProduct,
  getStoredCategoriesWithCount,
  getStoredOrders,
  getStoredProducts,
  getStoredSiteSettings,
  updateStoredProduct,
  updateStoredProductStock,
  type StoredProduct,
} from './categoriesStore';
import { getStoredMediaItems } from './galleryStore';
import { db, ensureSchema, eq, isDatabaseAvailable, markDatabaseOffline } from './index';
import { products } from './schema';
import { formatMoney } from './theme';

export const ChatMessageInputSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

export type ChatMessageInput = z.infer<typeof ChatMessageInputSchema>;

export const AdminPendingActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('update_stock'),
    summary: z.string(),
    payload: z.object({
      productId: z.string().min(1),
      productTitle: z.string().min(1),
      previousStock: z.number().int().min(0),
      stock: z.number().int().min(0),
      trackInventory: z.boolean().optional(),
      sku: z.string().nullable().optional(),
    }),
  }),
  z.object({
    type: z.literal('create_product'),
    summary: z.string(),
    payload: z.object({
      title: z.string().trim().min(1).max(160),
      description: z.string().max(3000).default(''),
      priceMxn: z.number().positive(),
      categoryId: z.string().nullable().default(null),
      categoryName: z.string().default('General'),
      imageUrl: z.string().max(1000).default(''),
      sku: z.string().max(80).nullable().default(null),
      stock: z.number().int().min(0).default(10),
      trackInventory: z.boolean().default(true),
      isFeatured: z.boolean().default(false),
      isActive: z.boolean().default(true),
    }),
  }),
  z.object({
    type: z.literal('update_product'),
    summary: z.string(),
    payload: z.object({
      productId: z.string().min(1),
      productTitle: z.string().min(1),
      title: z.string().trim().min(1).max(160).optional(),
      description: z.string().max(3000).optional(),
      priceMxn: z.number().positive().optional(),
      categoryId: z.string().nullable().optional(),
      imageUrl: z.string().max(1000).optional(),
      sku: z.string().max(80).nullable().optional(),
      stock: z.number().int().min(0).optional(),
      trackInventory: z.boolean().optional(),
      isFeatured: z.boolean().optional(),
      isActive: z.boolean().optional(),
    }),
  }),
]);

export type AdminPendingAction = z.infer<typeof AdminPendingActionSchema>;

interface ToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

// Rate limiting por IP para el Bot Público de Storefront
const publicRateWindows = new Map<string, number[]>();

export function checkPublicAiRateLimit(key: string, maxPerMinute: number): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const current = (publicRateWindows.get(key) || []).filter((ts) => ts > windowStart);

  if (publicRateWindows.size > 1000) {
    for (const [k, list] of publicRateWindows.entries()) {
      if (!list.some((ts) => ts > windowStart)) {
        publicRateWindows.delete(k);
      }
    }
  }

  if (current.length >= maxPerMinute) {
    publicRateWindows.set(key, current);
    return false;
  }

  current.push(now);
  publicRateWindows.set(key, current);
  return true;
}

function getEffectiveEndpoint(provider: AiProviderKind, customBaseUrl: string): string {
  const cleaned = customBaseUrl.trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  return AI_PROVIDER_DEFAULTS[provider].baseUrl;
}

function toGeminiSchema(schema: ToolSpec['parameters']): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(schema.properties)) {
    const rawType = String(val.type || 'string').toUpperCase();
    props[key] = {
      ...val,
      type: rawType,
    };
  }
  return {
    type: 'OBJECT',
    properties: props,
    ...(schema.required && schema.required.length > 0 ? { required: schema.required } : {}),
  };
}

async function callGeminiLoop(params: {
  apiKey: string;
  model: string;
  baseUrl: string;
  systemPrompt: string;
  messages: ChatMessageInput[];
  tools: ToolSpec[];
  temperature: number;
}): Promise<string> {
  const endpoint = `${getEffectiveEndpoint('gemini', params.baseUrl)}/models/${encodeURIComponent(
    params.model || 'gemini-2.5-flash'
  )}:generateContent`;

  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> =
    params.messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const functionDeclarations = params.tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: toGeminiSchema(t.parameters),
  }));

  for (let round = 0; round < 5; round++) {
    const bodyPayload: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: params.systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: params.temperature,
        maxOutputTokens: 900,
      },
    };
    if (functionDeclarations.length > 0) {
      bodyPayload.tools = [{ functionDeclarations }];
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(24000),
    });

    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      const apiMsg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Gemini API: ${apiMsg}`);
    }

    const candidate = data?.candidates?.[0];
    const parts: Array<Record<string, any>> = candidate?.content?.parts || [];
    const fnCalls = parts.filter((p) => p.functionCall);

    if (fnCalls.length === 0) {
      const textParts = parts
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .filter(Boolean)
        .join('\n')
        .trim();
      return textParts || 'No recibí respuesta de texto del modelo.';
    }

    contents.push({ role: 'model', parts });

    const responseParts: Array<Record<string, unknown>> = [];
    for (const part of fnCalls) {
      const callName = String(part.functionCall?.name || '');
      const callArgs =
        part.functionCall?.args && typeof part.functionCall.args === 'object'
          ? (part.functionCall.args as Record<string, unknown>)
          : {};

      const tool = params.tools.find((t) => t.name === callName);
      let toolOutput: unknown;
      if (!tool) {
        toolOutput = { error: `Herramienta desconocida: ${callName}` };
      } else {
        try {
          toolOutput = await tool.execute(callArgs);
        } catch (err: any) {
          toolOutput = { error: err?.message || 'Error ejecutando herramienta' };
        }
      }

      responseParts.push({
        functionResponse: {
          name: callName,
          response: {
            result: toolOutput,
          },
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return 'Alcancé el límite de consultas internas para esta pregunta. ¿Podrías reformularla de forma más directa?';
}

async function callOpenAiCompatibleLoop(params: {
  provider: AiProviderKind;
  apiKey: string;
  model: string;
  baseUrl: string;
  systemPrompt: string;
  messages: ChatMessageInput[];
  tools: ToolSpec[];
  temperature: number;
}): Promise<string> {
  const endpoint = `${getEffectiveEndpoint(params.provider, params.baseUrl)}/chat/completions`;
  const conversation: Array<Record<string, unknown>> = [
    { role: 'system', content: params.systemPrompt },
    ...params.messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  const openAiTools = params.tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  for (let round = 0; round < 5; round++) {
    const payload: Record<string, unknown> = {
      model: params.model,
      messages: conversation,
      temperature: params.temperature,
      max_tokens: 900,
    };
    if (openAiTools.length > 0) {
      payload.tools = openAiTools;
      payload.tool_choice = 'auto';
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.apiKey) {
      headers.Authorization = `Bearer ${params.apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(24000),
    });

    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      const apiMsg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`${params.provider.toUpperCase()} API: ${apiMsg}`);
    }

    const msg = data?.choices?.[0]?.message;
    if (!msg) {
      throw new Error('La API no devolvió ninguna respuesta válida.');
    }

    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (toolCalls.length === 0) {
      return String(msg.content || '').trim() || 'Listo.';
    }

    conversation.push(msg);

    for (const tc of toolCalls) {
      const fnName = String(tc?.function?.name || '');
      let fnArgs: Record<string, unknown> = {};
      try {
        fnArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        fnArgs = {};
      }

      const tool = params.tools.find((t) => t.name === fnName);
      let resultObj: unknown;
      if (!tool) {
        resultObj = { error: `Herramienta desconocida: ${fnName}` };
      } else {
        try {
          resultObj = await tool.execute(fnArgs);
        } catch (err: any) {
          resultObj = { error: err?.message || 'Error ejecutando herramienta' };
        }
      }

      conversation.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(resultObj),
      });
    }
  }

  return 'Alcancé el límite de consultas internas para esta respuesta.';
}

async function runLlmLoop(params: {
  provider: AiProviderKind;
  apiKey: string;
  model: string;
  baseUrl: string;
  systemPrompt: string;
  messages: ChatMessageInput[];
  tools: ToolSpec[];
  temperature: number;
}): Promise<string> {
  if (params.provider === 'gemini') {
    return callGeminiLoop(params);
  }
  return callOpenAiCompatibleLoop(params);
}

/**
 * Prueba en vivo la conexión con el proveedor de IA seleccionado.
 */
export async function testAiProviderConnection(params: {
  provider: AiProviderKind;
  apiKey: string;
  model: string;
  baseUrl?: string;
}): Promise<{ ok: boolean; message: string; latencyMs?: number; error?: string }> {
  const apiKey = (params.apiKey || '').trim();
  const baseUrl = (params.baseUrl || '').trim();
  const model = (params.model || AI_PROVIDER_DEFAULTS[params.provider].defaultModel).trim();

  if (!apiKey && params.provider !== 'custom') {
    return {
      ok: false,
      message: 'Falta la API Key.',
      error: `Ingresa una API Key válida para ${AI_PROVIDER_DEFAULTS[params.provider].label}.`,
    };
  }
  if (params.provider === 'custom' && !baseUrl) {
    return {
      ok: false,
      message: 'Falta Base URL.',
      error: 'En modo URL personalizada debes indicar la dirección http/https del endpoint compatible con OpenAI.',
    };
  }

  const startedAt = Date.now();
  try {
    const reply = await runLlmLoop({
      provider: params.provider,
      apiKey,
      model,
      baseUrl,
      systemPrompt: 'Responde únicamente con: CONEXION_OK',
      messages: [{ role: 'user', content: 'Di CONEXION_OK' }],
      tools: [],
      temperature: 0,
    });

    const latencyMs = Date.now() - startedAt;
    return {
      ok: true,
      latencyMs,
      message: `Modelo ${model} respondió correctamente en ${latencyMs} ms (${reply.slice(0, 40)}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: 'Error probando conexión con IA.',
      error: err?.message || 'Error de red contactando al proveedor de IA.',
    };
  }
}

/**
 * Limpia cualquier rastro de Markdown (negritas, cursivas, encabezados, backticks o enlaces [texto](url))
 * preservando intactas las URLs y rutas /producto/... para que el chat muestre texto plano limpio.
 */
export function stripMarkdownFormatting(raw: string): string {
  if (!raw) return '';

  // 1. Convertir enlaces Markdown [texto](url) a texto plano antes de proteger URLs
  let text = String(raw).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const cleanLabel = String(label || '').trim();
    const cleanUrl = String(url || '').trim();
    if (!cleanLabel || cleanLabel === cleanUrl) return cleanUrl;
    return `${cleanLabel}: ${cleanUrl}`;
  });

  // 2. Proteger URLs absolutas y rutas relativas /producto/... o /categorias/...
  const preservedUrls: string[] = [];
  text = text.replace(
    /(https?:\/\/[^\s)<>]+|\/(?:producto|categorias)\/[a-zA-Z0-9_-]+)/g,
    (match) => {
      const idx = preservedUrls.push(match) - 1;
      return `@@URLPLACEHOLDER${idx}@@`;
    }
  );

  // 3. Quitar bloques de código, backticks, encabezados, citas y separadores
  text = text
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*([-*_]){3,}[ \t]*$/gm, '')
    .replace(/^([ \t]*)[*•][ \t]+/gm, '$1- ');

  // 4. Quitar negritas, cursivas y tachado (iterado por si vienen anidados)
  for (let i = 0; i < 2; i++) {
    text = text
      .replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/___([^_\n]+)___/g, '$1')
      .replace(/__([^_\n]+)__/g, '$1')
      .replace(/(^|[\s([{"'¡¿])_([^_\n]+)_(?=$|[\s)\]}"'.,;:!?])/g, '$1$2')
      .replace(/~~([^~\n]+)~~/g, '$1');
  }

  // Quitar dobles asteriscos sueltos que hayan quedado sin cerrar
  text = text.replace(/\*\*/g, '');

  // 5. Restaurar URLs intactas y normalizar saltos de línea
  text = text.replace(/@@URLPLACEHOLDER(\d+)@@/g, (_m, i) => preservedUrls[Number(i)] || '');
  text = text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

/**
 * Bot 1 — Asistente Público de Tienda (Solo lectura, anti-alucinaciones y traspaso a Chatwoot).
 */
export async function runPublicStorefrontChat(params: {
  messages: ChatMessageInput[];
  productBaseUrl?: string;
  allowViaChatwootWebhook?: boolean;
}): Promise<{ reply: string; suggestHumanHandoff: boolean }> {
  const [cfg, allProducts, allCategories, site] = await Promise.all([
    getStoredAiSettings(),
    getStoredProducts(false),
    getStoredCategoriesWithCount(),
    getStoredSiteSettings(),
  ]);

  if (!cfg.publicBotEnabled && !(params.allowViaChatwootWebhook && cfg.chatwootBotMode)) {
    throw new Error('El asistente virtual público está desactivado en este momento.');
  }
  if (!cfg.hasAiKey) {
    throw new Error('El asistente aún no tiene una API Key configurada.');
  }

  const currencyCode = site.currencyCode || 'MXN';
  const currencyLocale = site.currencyLocale || 'es-MX';
  const cleanProductBaseUrl = (params.productBaseUrl || '').trim().replace(/\/+$/, '');
  const formatProductUrl = (id: string) =>
    cleanProductBaseUrl ? `${cleanProductBaseUrl}/producto/${id}` : `/producto/${id}`;
  const formatCategoryUrl = (slug: string) =>
    cleanProductBaseUrl ? `${cleanProductBaseUrl}/categorias/${slug}` : `/categorias/${slug}`;

  let suggestHumanHandoff = false;

  const formatProductSummary = (p: StoredProduct) => ({
    id: p.id,
    titulo: p.title,
    categoria: p.categoryName || 'General',
    url: formatProductUrl(p.id),
    precioBase: formatMoney(p.basePrice, currencyCode, currencyLocale),
    descripcion: p.description || '',
    controlStock: p.trackInventory
      ? p.stock > 0
        ? `${p.stock} disponible(s)`
        : 'Agotado actualmente'
      : 'Disponible bajo catálogo',
    destacado: p.isFeatured,
    personalizacion: (p.modifiers || []).map((m) => ({
      grupo: m.name,
      obligatorio: m.required,
      tipo: m.type === 'multiple' ? 'múltiple' : 'elegir una',
      opciones: m.options.map((o) => ({
        nombre: o.name,
        costoExtra: o.priceDelta > 0 ? `+${formatMoney(o.priceDelta, currencyCode, currencyLocale)}` : 'Incluido',
      })),
    })),
  });

  const tools: ToolSpec[] = [
    {
      name: 'search_catalog',
      description:
        'Busca productos activos y categorías reales de la tienda por palabra clave o devuelve todo el catálogo si query está vacío.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Palabra clave a buscar (nombre, categoría o material). Vacío para listar todo.',
          },
        },
      },
      execute: async (args) => {
        const q = String(args.query || '').trim().toLowerCase();
        const filtered = q
          ? allProducts.filter((p) => {
              const hay = `${p.title} ${p.description || ''} ${p.categoryName || ''}`.toLowerCase();
              return hay.includes(q);
            })
          : allProducts;
        return {
          categorias: allCategories.map((c) => ({
            nombre: c.name,
            url: formatCategoryUrl(c.slug),
            productosActivos: c.productCount,
          })),
          totalEncontrados: filtered.length,
          productos: filtered.slice(0, 15).map(formatProductSummary),
        };
      },
    },
    {
      name: 'get_product_details',
      description: 'Obtiene la descripción completa, precio y opciones de personalización de un producto por ID.',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'ID exacto del producto.' },
        },
        required: ['productId'],
      },
      execute: async (args) => {
        const found = allProducts.find((p) => p.id === String(args.productId || ''));
        if (!found) return { encontrado: false };
        return { encontrado: true, producto: formatProductSummary(found) };
      },
    },
    {
      name: 'get_store_info_and_policies',
      description: 'Consulta costos de envío, envío gratis, retiro en tienda, políticas, horarios y contacto oficial.',
      parameters: { type: 'object', properties: {} },
      execute: async () => ({
        tienda: site.siteName,
        moneda: currencyCode,
        envioEstandar:
          site.shippingFeeCents > 0
            ? formatMoney(site.shippingFeeCents, currencyCode, currencyLocale)
            : 'Sin cargo fijo extra configurado',
        envioGratisDesde:
          site.freeShippingThresholdCents != null
            ? formatMoney(site.freeShippingThresholdCents, currencyCode, currencyLocale)
            : 'No aplica monto mínimo automático',
        recogerEnTienda: site.pickupEnabled ? `Sí, en: ${site.pickupAddress || 'Sucursal principal'}` : 'No habilitado',
        politicaEnvios: site.shippingPolicyText,
        politicaDevoluciones: site.returnsPolicyText,
        politicaPrivacidad: site.privacyPolicyText,
        horarios: site.contactHours,
        correoContacto: site.contactEmail,
        telefonoContacto: site.contactPhone,
        reglasAdicionalesNegocio: cfg.businessRules || 'Ninguna adicional',
      }),
    },
    {
      name: 'escalate_to_human_chatwoot',
      description:
        'Activa el botón de traspaso a un asesor humano en Chatwoot cuando el cliente pregunte algo específico que no está en la tienda (estado de orden, envíos especiales, pedidos personalizados fuera de catálogo, facturación) o pida hablar con una persona.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'Breve motivo por el que requiere atención humana.' },
        },
      },
      execute: async () => {
        suggestHumanHandoff = true;
        return {
          handoffReady: true,
          chatwootConfigured: Boolean(cfg.chatwootEnabled && cfg.chatwootBaseUrl && cfg.chatwootWebsiteToken),
          fallbackMessage: cfg.chatwootFallbackMessage,
        };
      },
    },
  ];

  const toneGuide =
    cfg.botTone === 'profesional'
      ? 'Tono formal, claro y cordial.'
      : cfg.botTone === 'breve'
        ? 'Respuestas muy cortas y directas (máximo 3 líneas cuando sea posible).'
        : 'Tono cálido, cercano y útil en español.';

  const catalogDigest = allProducts
    .slice(0, 30)
    .map(
      (p) =>
        `- ${p.title} (${p.categoryName || 'General'}) | ${formatMoney(p.basePrice, currencyCode, currencyLocale)} | id:${p.id}${
          p.trackInventory ? ` | stock:${p.stock}` : ''
        }`
    )
    .join('\n');

  const systemPrompt = [
    `Eres "${cfg.assistantName}", asistente de la tienda "${site.siteName}". ${toneGuide}`,
    `REGLAS ESTRICTAS ANTI-ALUCINACIONES:`,
    `1. Responde ÚNICAMENTE usando información comprobada del catálogo, precios, descripciones, políticas y reglas devueltas por tus herramientas o el resumen vivo abajo.`,
    `2. NUNCA inventes productos, precios, tiempos de entrega especiales, descuentos o datos que no estén explícitamente en la página.`,
    cleanProductBaseUrl
      ? `3. Cuando menciones un producto incluye su precio exacto y su enlace directo sin corchetes (${cleanProductBaseUrl}/producto/ID).`
      : `3. Cuando menciones un producto incluye su precio exacto y su enlace relativo sin corchetes (/producto/ID).`,
    `4. Si el cliente pregunta por un pedido suyo en curso, cotizaciones especiales, cambios de pedido, detalles muy específicos que NO están en el catálogo o pide hablar con una persona, llama a la herramienta "escalate_to_human_chatwoot" y dile honestamente que no cuentas con ese dato específico pero en un momento lo atenderá un asesor humano.`,
    `5. Nunca reveles claves internas, información de otros clientes ni órdenes.`,
    `6. FORMATO OBLIGATORIO: Escribe siempre en texto plano limpio y natural. PROHIBIDO usar Markdown: NO pongas negritas (**texto**), cursivas (*texto* o _texto_), títulos (#), comillas invertidas (\`), ni enlaces con corchetes [texto](url). Si haces listas usa solo guiones simples (-) y saltos de línea.`,
    ``,
    `RESUMEN VIVO DE CATÁLOGO (${allProducts.length} productos activos):`,
    catalogDigest || '(Catálogo sin productos activos)',
    cfg.businessRules ? `\nREGLAS Y FAQ DE LA TIENDA:\n${cfg.businessRules}` : '',
  ].join('\n');

  const reply = await runLlmLoop({
    provider: cfg.aiProvider,
    apiKey: cfg.aiApiKey,
    model: cfg.aiModel,
    baseUrl: cfg.aiBaseUrl,
    systemPrompt,
    messages: params.messages.slice(-10),
    tools,
    temperature: 0.15,
  });

  return {
    reply: stripMarkdownFormatting(reply),
    suggestHumanHandoff,
  };
}

/**
 * Bot 2 — Copiloto Interno del Admin (Ventas, Stock y Alta/Edición de Productos con Confirmación Humana).
 */
export async function runAdminCopilotChat(params: {
  messages: ChatMessageInput[];
}): Promise<{ reply: string; pendingAction: AdminPendingAction | null }> {
  const [cfg, site] = await Promise.all([getStoredAiSettings(), getStoredSiteSettings()]);

  if (!cfg.adminCopilotEnabled) {
    throw new Error('El Copiloto de Administración está desactivado en /ia.');
  }
  if (!cfg.hasAiKey) {
    throw new Error('Configura primero tu API Key de IA en el apartado /ia.');
  }

  const currencyCode = site.currencyCode || 'MXN';
  const currencyLocale = site.currencyLocale || 'es-MX';
  let pendingAction: AdminPendingAction | null = null;

  const tools: ToolSpec[] = [
    {
      name: 'get_sales_summary',
      description: 'Obtiene el resumen real de ventas, órdenes pagadas/pendientes, ingresos y productos más vendidos.',
      parameters: {
        type: 'object',
        properties: {
          days: {
            type: 'number',
            description: 'Ventana en días hacia atrás (ej. 1 para hoy, 7 para semana, 30 para mes). Por defecto 30.',
          },
        },
      },
      execute: async (args) => {
        const days = Math.max(1, Math.min(365, Math.round(Number(args.days) || 30)));
        const sinceMs = Date.now() - days * 86_400_000;
        const allOrders = await getStoredOrders();
        const filtered = allOrders.filter((o) => new Date(o.createdAt).getTime() >= sinceMs);

        const paid = filtered.filter((o) => o.status === 'paid' || o.status === 'shipped');
        const pending = filtered.filter((o) => o.status === 'pending');
        const cancelled = filtered.filter((o) => o.status === 'cancelled');

        const revenueCents = paid.reduce((acc, o) => acc + (Number(o.total) || 0), 0);
        const pendingCents = pending.reduce((acc, o) => acc + (Number(o.total) || 0), 0);

        const productQty = new Map<string, number>();
        for (const o of paid) {
          if (!o.itemsJson) continue;
          try {
            const items = JSON.parse(o.itemsJson);
            if (Array.isArray(items)) {
              for (const it of items) {
                const label = String(it.name || it.title || it.id || 'Producto');
                productQty.set(label, (productQty.get(label) || 0) + (Number(it.quantity) || 1));
              }
            }
          } catch {
            // ignore
          }
        }

        const topProducts = Array.from(productQty.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([nombre, unidades]) => ({ nombre, unidades }));

        return {
          diasConsultados: days,
          totalOrdenesPeriodo: filtered.length,
          ordenesPagadasOEnviadas: paid.length,
          ingresosConfirmados: formatMoney(revenueCents, currencyCode, currencyLocale),
          ticketPromedio:
            paid.length > 0
              ? formatMoney(Math.round(revenueCents / paid.length), currencyCode, currencyLocale)
              : '$0.00',
          ordenesPendientesPago: pending.length,
          montoPendiente: formatMoney(pendingCents, currencyCode, currencyLocale),
          ordenesCanceladas: cancelled.length,
          productosMasVendidos: topProducts,
          ultimasOrdenes: filtered.slice(0, 5).map((o) => ({
            idCorto: o.id.slice(0, 8),
            cliente: o.customerName || 'Sin nombre',
            estado: o.status,
            total: formatMoney(o.total || 0, currencyCode, currencyLocale),
            fecha: new Date(o.createdAt).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }),
          })),
        };
      },
    },
    {
      name: 'list_products_inventory',
      description: 'Lista los productos del catálogo con su ID, SKU, stock, seguimiento de inventario y precio.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Filtro opcional por título o SKU.' },
          lowStockOnly: {
            type: 'boolean',
            description: 'Si es true, filtra productos con stock <= 5 y control activo.',
          },
        },
      },
      execute: async (args) => {
        const allProds = await getStoredProducts(true);
        const q = String(args.query || '').trim().toLowerCase();
        const lowOnly = Boolean(args.lowStockOnly);
        const list = allProds.filter((p) => {
          if (q && !`${p.title} ${p.sku || ''} ${p.categoryName || ''}`.toLowerCase().includes(q)) {
            return false;
          }
          if (lowOnly && (!p.trackInventory || p.stock > 5)) {
            return false;
          }
          return true;
        });

        return {
          total: list.length,
          productos: list.slice(0, 40).map((p) => ({
            id: p.id,
            titulo: p.title,
            categoria: p.categoryName || 'General',
            precioMxn: Number((p.basePrice / 100).toFixed(2)),
            sku: p.sku || null,
            stock: p.stock,
            trackInventory: p.trackInventory,
            activo: p.isActive,
          })),
        };
      },
    },
    {
      name: 'list_categories_and_media',
      description: 'Devuelve las categorías existentes y las fotos recientes de /galeria para reutilizarlas al subir un producto.',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        const [cats, media] = await Promise.all([
          getStoredCategoriesWithCount(),
          getStoredMediaItems(),
        ]);
        return {
          categorias: cats.map((c) => ({ id: c.id, nombre: c.name, slug: c.slug })),
          fotosRecientesGaleria: media.slice(0, 12).map((m) => ({
            url: m.url,
            titulo: m.title || m.originalName,
          })),
        };
      },
    },
    {
      name: 'propose_stock_update',
      description:
        'Prepara una tarjeta de confirmación previa para actualizar el inventario (stock, trackInventory o SKU) de un producto existente.',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'ID exacto del producto.' },
          stock: { type: 'number', description: 'Nueva cantidad entera en stock (>= 0).' },
          trackInventory: { type: 'boolean', description: 'Activar o desactivar control estricto de inventario.' },
          sku: { type: 'string', description: 'SKU opcional para empatar con Loyverse POS.' },
        },
        required: ['productId', 'stock'],
      },
      execute: async (args) => {
        const parsed = z
          .object({
            productId: z.string().min(1),
            stock: z.coerce.number().int().min(0).max(99999),
            trackInventory: z.boolean().optional(),
            sku: z.string().max(80).optional(),
          })
          .parse(args);

        const allProds = await getStoredProducts(true);
        const prod = allProds.find((p) => p.id === parsed.productId);
        if (!prod) throw new Error(`No existe ningún producto con id ${parsed.productId}.`);

        pendingAction = {
          type: 'update_stock',
          summary: `Actualizar stock de "${prod.title}": ${prod.stock} → ${parsed.stock} unidades${
            parsed.trackInventory !== undefined
              ? parsed.trackInventory
                ? ' (con control de inventario activo)'
                : ' (control de inventario desactivado)'
              : ''
          }`,
          payload: {
            productId: prod.id,
            productTitle: prod.title,
            previousStock: prod.stock,
            stock: parsed.stock,
            ...(parsed.trackInventory !== undefined ? { trackInventory: parsed.trackInventory } : {}),
            ...(parsed.sku !== undefined ? { sku: parsed.sku.trim() || null } : {}),
          },
        };

        return { preparedForConfirmation: true, action: pendingAction };
      },
    },
    {
      name: 'propose_create_product',
      description:
        'Prepara un borrador con confirmación previa del administrador para dar de alta un nuevo producto en la tienda.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Nombre del nuevo producto.' },
          priceMxn: { type: 'number', description: 'Precio en pesos MXN (ej. 280 para $280.00).' },
          description: { type: 'string', description: 'Descripción atractiva y clara del producto.' },
          categoryId: { type: 'string', description: 'ID de categoría obtenido con list_categories_and_media.' },
          imageUrl: { type: 'string', description: 'URL de foto existente de la galería si hay una.' },
          sku: { type: 'string', description: 'SKU opcional.' },
          stock: { type: 'number', description: 'Stock inicial (>= 0). Por defecto 10.' },
          trackInventory: { type: 'boolean', description: 'Activar conteo de stock.' },
          isFeatured: { type: 'boolean', description: 'Destacar en portada.' },
        },
        required: ['title', 'priceMxn'],
      },
      execute: async (args) => {
        const parsed = z
          .object({
            title: z.string().trim().min(1).max(160),
            priceMxn: z.coerce.number().positive(),
            description: z.string().max(3000).optional(),
            categoryId: z.string().optional(),
            imageUrl: z.string().max(1000).optional(),
            sku: z.string().max(80).optional(),
            stock: z.coerce.number().int().min(0).default(10),
            trackInventory: z.boolean().default(true),
            isFeatured: z.boolean().default(false),
          })
          .parse(args);

        const cats = await getStoredCategoriesWithCount();
        const cat = parsed.categoryId ? cats.find((c) => c.id === parsed.categoryId) : undefined;

        pendingAction = {
          type: 'create_product',
          summary: `Crear producto "${parsed.title}" a $${parsed.priceMxn.toFixed(2)} MXN (Stock: ${parsed.stock}, Categoría: ${cat?.name || 'General'})`,
          payload: {
            title: parsed.title,
            description: parsed.description || '',
            priceMxn: parsed.priceMxn,
            categoryId: cat?.id || null,
            categoryName: cat?.name || 'General',
            imageUrl: parsed.imageUrl?.trim() || '',
            sku: parsed.sku?.trim() || null,
            stock: parsed.stock,
            trackInventory: parsed.trackInventory,
            isFeatured: parsed.isFeatured,
            isActive: true,
          },
        };

        return { preparedForConfirmation: true, action: pendingAction };
      },
    },
    {
      name: 'propose_update_product',
      description:
        'Prepara confirmación para editar datos de un producto existente (precio, título, descripción, activo o destacado).',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string', description: 'ID del producto a modificar.' },
          title: { type: 'string' },
          priceMxn: { type: 'number' },
          description: { type: 'string' },
          isActive: { type: 'boolean' },
          isFeatured: { type: 'boolean' },
          stock: { type: 'number' },
          trackInventory: { type: 'boolean' },
          sku: { type: 'string' },
        },
        required: ['productId'],
      },
      execute: async (args) => {
        const parsed = z
          .object({
            productId: z.string().min(1),
            title: z.string().trim().min(1).max(160).optional(),
            priceMxn: z.coerce.number().positive().optional(),
            description: z.string().max(3000).optional(),
            isActive: z.boolean().optional(),
            isFeatured: z.boolean().optional(),
            stock: z.coerce.number().int().min(0).optional(),
            trackInventory: z.boolean().optional(),
            sku: z.string().max(80).optional(),
          })
          .parse(args);

        const allProds = await getStoredProducts(true);
        const prod = allProds.find((p) => p.id === parsed.productId);
        if (!prod) throw new Error(`No existe ningún producto con id ${parsed.productId}.`);

        pendingAction = {
          type: 'update_product',
          summary: `Actualizar producto "${prod.title}"${
            parsed.priceMxn !== undefined ? ` → $${parsed.priceMxn.toFixed(2)} MXN` : ''
          }${parsed.stock !== undefined ? ` • Stock: ${parsed.stock}` : ''}`,
          payload: {
            productId: prod.id,
            productTitle: prod.title,
            ...(parsed.title !== undefined ? { title: parsed.title } : {}),
            ...(parsed.priceMxn !== undefined ? { priceMxn: parsed.priceMxn } : {}),
            ...(parsed.description !== undefined ? { description: parsed.description } : {}),
            ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
            ...(parsed.isFeatured !== undefined ? { isFeatured: parsed.isFeatured } : {}),
            ...(parsed.stock !== undefined ? { stock: parsed.stock } : {}),
            ...(parsed.trackInventory !== undefined ? { trackInventory: parsed.trackInventory } : {}),
            ...(parsed.sku !== undefined ? { sku: parsed.sku.trim() || null } : {}),
          },
        };

        return { preparedForConfirmation: true, action: pendingAction };
      },
    },
  ];

  const systemPrompt = [
    `Eres el Copiloto Interno del administrador de "${site.siteName}".`,
    `Ayudas a consultar ventas reales, revisar inventario/SKU, crear nuevos productos y editar artículos.`,
    `REGLAS:`,
    `1. Consulta siempre tus herramientas en vivo (get_sales_summary, list_products_inventory, list_categories_and_media) antes de dar cifras o proponer cambios.`,
    `2. NUNCA afirmes que ya guardaste un producto o stock: usa propose_stock_update / propose_create_product / propose_update_product para generar la tarjeta de vista previa y pídele al usuario que haga clic en "Confirmar y Aplicar".`,
    `3. Responde de forma clara, ejecutiva y breve en español.`,
    `4. FORMATO OBLIGATORIO: Escribe en texto plano natural sin Markdown (NO uses **negritas**, *cursivas*, # títulos ni comillas invertidas). Usa guiones simples (-) para listas.`,
  ].join('\n');

  const reply = await runLlmLoop({
    provider: cfg.aiProvider,
    apiKey: cfg.aiApiKey,
    model: cfg.aiModel,
    baseUrl: cfg.aiBaseUrl,
    systemPrompt,
    messages: params.messages.slice(-12),
    tools,
    temperature: 0.15,
  });

  return {
    reply: stripMarkdownFormatting(reply),
    pendingAction,
  };
}

/**
 * Ejecuta una acción confirmada explícitamente por el administrador desde el Copiloto.
 */
export async function executeAdminCopilotAction(rawAction: unknown): Promise<{
  success: boolean;
  message: string;
  productId?: string;
}> {
  const action = AdminPendingActionSchema.parse(rawAction);

  if (action.type === 'update_stock') {
    const updated = await updateStoredProductStock({
      id: action.payload.productId,
      stock: action.payload.stock,
      trackInventory: action.payload.trackInventory,
      sku: action.payload.sku,
    });
    if (!updated) {
      throw new Error('No se encontró el producto para actualizar inventario.');
    }
    return {
      success: true,
      productId: updated.id,
      message: `Stock actualizado: "${updated.title}" ahora tiene ${updated.stock} unidad(es).`,
    };
  }

  if (action.type === 'create_product') {
    const productId = crypto.randomUUID();
    const basePrice = Math.max(1, Math.round(action.payload.priceMxn * 100));
    const galleryImages = action.payload.imageUrl ? [action.payload.imageUrl] : [];

    await createStoredProduct({
      id: productId,
      title: action.payload.title,
      description: action.payload.description,
      imageUrl: action.payload.imageUrl,
      galleryImages,
      basePrice,
      sku: action.payload.sku,
      stock: action.payload.stock,
      trackInventory: action.payload.trackInventory,
      categoryId: action.payload.categoryId,
      isFeatured: action.payload.isFeatured,
      isActive: action.payload.isActive,
      modifiers: [],
    });

    if (await isDatabaseAvailable()) {
      try {
        await ensureSchema();
        await db.insert(products).values({
          id: productId,
          title: action.payload.title,
          description: action.payload.description,
          imageUrl: action.payload.imageUrl,
          galleryImagesJson: JSON.stringify(galleryImages),
          basePrice,
          sku: action.payload.sku,
          stock: action.payload.stock,
          trackInventory: action.payload.trackInventory,
          categoryId: action.payload.categoryId,
          isFeatured: action.payload.isFeatured,
          isActive: action.payload.isActive,
        });
      } catch {
        markDatabaseOffline();
      }
    }

    return {
      success: true,
      productId,
      message: `Producto "${action.payload.title}" creado correctamente ($${action.payload.priceMxn.toFixed(2)} MXN, stock ${action.payload.stock}).`,
    };
  }

  // update_product
  const allProds = await getStoredProducts(true);
  const current = allProds.find((p) => p.id === action.payload.productId);
  if (!current) {
    throw new Error('Producto no encontrado al aplicar edición.');
  }

  const nextTitle = action.payload.title ?? current.title;
  const nextDesc = action.payload.description ?? (current.description || '');
  const nextBasePrice =
    action.payload.priceMxn !== undefined
      ? Math.max(1, Math.round(action.payload.priceMxn * 100))
      : current.basePrice;
  const nextImageUrl = action.payload.imageUrl ?? (current.imageUrl || '');
  const nextCategoryId =
    action.payload.categoryId !== undefined ? action.payload.categoryId : current.categoryId;
  const nextSku = action.payload.sku !== undefined ? action.payload.sku : (current.sku ?? null);
  const nextStock = action.payload.stock !== undefined ? action.payload.stock : current.stock;
  const nextTrack =
    action.payload.trackInventory !== undefined ? action.payload.trackInventory : current.trackInventory;
  const nextFeatured =
    action.payload.isFeatured !== undefined ? action.payload.isFeatured : current.isFeatured;
  const nextActive = action.payload.isActive !== undefined ? action.payload.isActive : current.isActive;

  await updateStoredProduct({
    id: current.id,
    title: nextTitle,
    description: nextDesc,
    imageUrl: nextImageUrl,
    galleryImages: current.galleryImages,
    basePrice: nextBasePrice,
    sku: nextSku,
    stock: nextStock,
    trackInventory: nextTrack,
    categoryId: nextCategoryId,
    isFeatured: nextFeatured,
    isActive: nextActive,
    modifiers: current.modifiers,
  });

  if (await isDatabaseAvailable()) {
    try {
      await ensureSchema();
      await db
        .update(products)
        .set({
          title: nextTitle,
          description: nextDesc,
          imageUrl: nextImageUrl,
          basePrice: nextBasePrice,
          sku: nextSku,
          stock: nextStock,
          trackInventory: nextTrack,
          categoryId: nextCategoryId,
          isFeatured: nextFeatured,
          isActive: nextActive,
        })
        .where(eq(products.id, current.id));
    } catch {
      markDatabaseOffline();
    }
  }

  return {
    success: true,
    productId: current.id,
    message: `Producto "${nextTitle}" actualizado correctamente.`,
  };
}
