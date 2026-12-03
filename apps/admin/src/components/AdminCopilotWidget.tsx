'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { AdminPendingAction } from '@esqueleto/core';

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  pendingAction?: AdminPendingAction | null;
}

const INITIAL_WELCOME: CopilotMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    '¡Hola! Soy tu Copiloto Admin. Puedo resumir tus ventas, revisar stock/SKU, o preparar cambios de inventario y productos nuevos (siempre te pediré confirmación antes de guardar).',
};

const QUICK_PROMPTS = [
  'Resumen de ventas de los últimos 30 días',
  '¿Qué productos tienen inventario bajo o agotado?',
  'Lista las categorías y últimas fotos disponibles',
];

export default function AdminCopilotWidget() {
  const pathname = usePathname();
  const router = useRouter();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<CopilotMessage[]>([INITIAL_WELCOME]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingConfirmAction, setPendingConfirmAction] = useState<AdminPendingAction | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      textareaRef.current?.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pendingConfirmAction, isOpen]);

  if (pathname === '/login') {
    return null;
  }

  const closePanel = () => {
    setIsOpen(false);
    setTimeout(() => toggleBtnRef.current?.focus(), 0);
  };

  const sendMessage = async (customText?: string) => {
    const clean = (customText ?? inputValue).trim();
    if (!clean || isLoading || isConfirming) return;

    const userMsg: CopilotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!customText) setInputValue('');
    setPendingConfirmAction(null);
    setStatusMessage('Consultando base de datos e IA...');
    setIsLoading(true);

    try {
      const apiMessages = nextMessages
        .filter((m) => m.id !== 'welcome')
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch('/api/ai/admin-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiMessages }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content:
              data.error ||
              'No se pudo obtener respuesta del Copiloto. Revisa tu API Key en IA, Telegram & Chat (/ia).',
          },
        ]);
        setStatusMessage(data.error || 'Error en Copiloto');
      } else {
        const action = (data.pendingAction || null) as AdminPendingAction | null;
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: String(data.reply || 'Listo.'),
            pendingAction: action,
          },
        ]);
        if (action) {
          setPendingConfirmAction(action);
        }
        setStatusMessage('');
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: 'Error de red al comunicarse con /api/ai/admin-chat.',
        },
      ]);
      setStatusMessage('Error de conexión');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirmAction || isConfirming) return;
    setIsConfirming(true);
    setStatusMessage('Aplicando cambio en la tienda...');

    try {
      const res = await fetch('/api/ai/admin-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmAction: pendingConfirmAction }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        setStatusMessage(data.error || data.message || 'No se pudo aplicar la acción.');
        setMessages((prev) => [
          ...prev,
          {
            id: `cf-err-${Date.now()}`,
            role: 'assistant',
            content: `No se pudo guardar el cambio: ${data.error || data.message || 'Error desconocido'}.`,
          },
        ]);
      } else {
        setPendingConfirmAction(null);
        setStatusMessage(data.message || 'Cambio aplicado correctamente.');
        setMessages((prev) => [
          ...prev,
          {
            id: `cf-ok-${Date.now()}`,
            role: 'assistant',
            content: `${data.message || 'Cambio aplicado con éxito.'}${
              data.productId ? ` (Ver en /productos/${data.productId})` : ''
            }`,
          },
        ]);
        router.refresh();
      }
    } catch {
      setStatusMessage('Error de red al guardar el cambio.');
    } finally {
      setIsConfirming(false);
    }
  };

  const actionTypeLabel = (type: AdminPendingAction['type']) => {
    if (type === 'update_stock') return 'Ajuste de Inventario';
    if (type === 'create_product') return 'Nuevo Producto';
    return 'Editar Producto';
  };

  return (
    <div className="fixed bottom-5 right-5 z-40">
      {!isOpen && (
        <button
          ref={toggleBtnRef}
          type="button"
          onClick={() => setIsOpen(true)}
          aria-expanded={false}
          aria-controls="admin-copilot-dialog"
          className="inline-flex items-center gap-2.5 rounded-full bg-gray-900 hover:bg-black text-white px-4 py-3 shadow-2xl border border-gray-700/60 transition-all hover:scale-105 active:scale-95 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
          <span className="text-xs font-extrabold tracking-tight">Copiloto Admin</span>
        </button>
      )}

      {isOpen && (
        <section
          id="admin-copilot-dialog"
          role="dialog"
          aria-modal="false"
          aria-label="Copiloto Admin de IA"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              closePanel();
            }
          }}
          className="w-[min(calc(100vw-2rem),26rem)] h-[min(78vh,38rem)] flex flex-col rounded-3xl bg-white border border-gray-200 shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <header className="bg-gray-900 text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-extrabold truncate">Copiloto Admin</h2>
              </div>
              <p className="text-[11px] text-gray-300 truncate">
                Ventas, inventario y alta asistida de productos
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Link
                href="/ia"
                className="rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] font-semibold text-gray-100 transition-colors"
                title="Configurar proveedor de IA, Telegram y Chatwoot"
              >
                Config /ia
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMessages([INITIAL_WELCOME]);
                  setPendingConfirmAction(null);
                  setStatusMessage('Conversación reiniciada');
                }}
                className="rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1 text-[11px] font-semibold text-gray-200 transition-colors"
                title="Limpiar chat"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={closePanel}
                aria-label="Cerrar copiloto"
                className="rounded-lg p-1 text-gray-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </header>

          {/* Mensajes */}
          <div
            role="log"
            aria-live="polite"
            className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-gray-50/70 text-xs sm:text-sm"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={msg.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start gap-1.5'}
              >
                <div
                  className={
                    msg.role === 'user'
                      ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-gray-900 text-white px-3.5 py-2 whitespace-pre-wrap leading-relaxed shadow-xs'
                      : 'max-w-[92%] rounded-2xl rounded-bl-sm bg-white border border-gray-200 text-gray-800 px-3.5 py-2 whitespace-pre-wrap leading-relaxed shadow-xs'
                  }
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {/* Tarjeta de confirmación obligatoria antes de mutar BD */}
            {pendingConfirmAction && (
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-2.5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-950">
                    {actionTypeLabel(pendingConfirmAction.type)}
                  </span>
                  <span className="text-[11px] font-semibold text-amber-900">
                    Requiere confirmación
                  </span>
                </div>
                <p className="text-xs font-bold text-gray-900 leading-snug">
                  {pendingConfirmAction.summary}
                </p>
                <div className="rounded-xl bg-white/80 border border-amber-200/80 p-2.5 text-[11px] text-gray-700 space-y-1">
                  {pendingConfirmAction.type === 'update_stock' && (
                    <>
                      <div>Producto: <strong>{pendingConfirmAction.payload.productTitle}</strong></div>
                      <div>Stock: {pendingConfirmAction.payload.previousStock} &rarr; <strong>{pendingConfirmAction.payload.stock}</strong></div>
                      {pendingConfirmAction.payload.sku !== undefined && (
                        <div>SKU: <code>{pendingConfirmAction.payload.sku || 'Sin SKU'}</code></div>
                      )}
                    </>
                  )}
                  {pendingConfirmAction.type === 'create_product' && (
                    <>
                      <div>Nombre: <strong>{pendingConfirmAction.payload.title}</strong></div>
                      <div>Precio: <strong>${pendingConfirmAction.payload.priceMxn.toFixed(2)} MXN</strong></div>
                      <div>Categoría: <strong>{pendingConfirmAction.payload.categoryName}</strong></div>
                      <div>Stock inicial: <strong>{pendingConfirmAction.payload.stock}</strong></div>
                    </>
                  )}
                  {pendingConfirmAction.type === 'update_product' && (
                    <>
                      <div>Producto: <strong>{pendingConfirmAction.payload.productTitle}</strong></div>
                      {pendingConfirmAction.payload.title && (
                        <div>Nuevo título: <strong>{pendingConfirmAction.payload.title}</strong></div>
                      )}
                      {pendingConfirmAction.payload.priceMxn !== undefined && (
                        <div>Nuevo precio: <strong>${pendingConfirmAction.payload.priceMxn.toFixed(2)} MXN</strong></div>
                      )}
                      {pendingConfirmAction.payload.stock !== undefined && (
                        <div>Nuevo stock: <strong>{pendingConfirmAction.payload.stock}</strong></div>
                      )}
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isConfirming}
                    onClick={handleConfirmAction}
                    className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {isConfirming ? 'Guardando...' : 'Confirmar y Aplicar'}
                  </button>
                  <button
                    type="button"
                    disabled={isConfirming}
                    onClick={() => {
                      setPendingConfirmAction(null);
                      setStatusMessage('Acción cancelada.');
                    }}
                    className="rounded-xl bg-white hover:bg-gray-100 border border-gray-300 text-gray-700 px-3 py-2 text-xs font-semibold transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <div ref={logEndRef} />
          </div>

          {/* Prompts rápidos */}
          <div className="px-3 pt-2 pb-1 bg-white border-t border-gray-100 flex flex-wrap gap-1.5 shrink-0">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isLoading || isConfirming}
                onClick={() => void sendMessage(prompt)}
                className="rounded-full bg-gray-100 hover:bg-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-700 transition-colors disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div
            role="status"
            aria-live="polite"
            className="px-3.5 text-[11px] font-medium text-indigo-700 min-h-4 bg-white"
          >
            {statusMessage}
          </div>

          {/* Caja de entrada */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="p-3 bg-white border-t border-gray-100 flex items-end gap-2 shrink-0"
          >
            <label htmlFor="admin-copilot-input" className="sr-only">
              Escribe una instrucción para el Copiloto Admin
            </label>
            <textarea
              ref={textareaRef}
              id="admin-copilot-input"
              rows={1}
              maxLength={1500}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Ej. Sube a 15 unidades el stock de Tote..."
              className="flex-1 resize-none rounded-xl border border-gray-300 px-3 py-2 text-xs sm:text-sm text-gray-900 placeholder-gray-400 focus:border-black focus:ring-black max-h-24"
            />
            <button
              type="submit"
              disabled={isLoading || isConfirming || !inputValue.trim()}
              className="rounded-xl bg-gray-900 hover:bg-black px-3.5 py-2 text-xs font-bold text-white transition-colors disabled:opacity-50 shrink-0"
            >
              {isLoading ? '...' : 'Enviar'}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
