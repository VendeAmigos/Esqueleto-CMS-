import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export * from './grid';

let connectionString =
  process.env.DATABASE_URL ||
  'postgres://admin:admin123@127.0.0.1:5432/esqueleto';

// Si estamos dentro del contenedor Docker o la URL ya apunta a postgres
const isInsideDocker = Boolean(
  typeof process !== 'undefined' &&
  (process.env.DOCKER_CONTAINER || (process.env.DATABASE_URL && process.env.DATABASE_URL.includes('@postgres:')))
);

if (isInsideDocker) {
  connectionString = connectionString
    .replace('@localhost:', '@postgres:')
    .replace('@127.0.0.1:', '@postgres:');
} else {
  // En máquina local fuera de Docker, conectar siempre a 127.0.0.1:5432 para evitar fallos con IPv6 (::1) en Windows
  connectionString = connectionString
    .replace('@postgres:', '@127.0.0.1:')
    .replace('@localhost:', '@127.0.0.1:');
}

export const client = postgres(connectionString, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 1,
});

export const db = drizzle(client, { schema });

let dbAlive: boolean | null = null;
let lastDbCheck = 0;
const DB_CHECK_INTERVAL = 15000;

export function markDatabaseOffline(): void {
  dbAlive = false;
  lastDbCheck = Date.now();
}

export async function isDatabaseAvailable(): Promise<boolean> {
  const now = Date.now();
  if (dbAlive !== null && (now - lastDbCheck < DB_CHECK_INTERVAL)) {
    return dbAlive;
  }

  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('CONNECT_TIMEOUT')), 350)
    );
    await Promise.race([client`SELECT 1`.simple(), timeout]);
    dbAlive = true;
    lastDbCheck = now;
    return true;
  } catch {
    dbAlive = false;
    lastDbCheck = now;
    return false;
  }
}

// Migración y auto-verificación en tiempo de ejecución
let schemaEnsured = false;
let schemaPromise: Promise<void> | null = null;

export async function ensureSchema(): Promise<void> {
  if (schemaEnsured) return;
  const available = await isDatabaseAvailable();
  if (!available) return;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    try {
      const statements = [
        `CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'customer',
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          image_url TEXT,
          grid_span TEXT NOT NULL DEFAULT '1x1',
          display_order INTEGER NOT NULL DEFAULT 0
        );`,
        `CREATE TABLE IF NOT EXISTS products (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT,
          image_url TEXT,
          gallery_images_json TEXT,
          base_price INTEGER NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT true,
          is_featured BOOLEAN NOT NULL DEFAULT false,
          category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `CREATE TABLE IF NOT EXISTS product_modifiers (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'single',
          required BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `CREATE TABLE IF NOT EXISTS modifier_options (
          id TEXT PRIMARY KEY,
          modifier_id TEXT NOT NULL REFERENCES product_modifiers(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          price_delta INTEGER NOT NULL DEFAULT 0,
          is_default BOOLEAN NOT NULL DEFAULT false
        );`,
        `ALTER TABLE categories ADD COLUMN IF NOT EXISTS image_url TEXT;`,
        `ALTER TABLE categories ADD COLUMN IF NOT EXISTS grid_span TEXT NOT NULL DEFAULT '1x1';`,
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;`,
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS gallery_images_json TEXT;`,
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS sku TEXT;`,
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS stock INTEGER NOT NULL DEFAULT 0;`,
        `ALTER TABLE products ADD COLUMN IF NOT EXISTS track_inventory BOOLEAN NOT NULL DEFAULT false;`,
        `CREATE TABLE IF NOT EXISTS site_settings (
          id TEXT PRIMARY KEY,
          site_name TEXT NOT NULL DEFAULT 'LUNNA DE COCO',
          logo_svg TEXT,
          logo_color TEXT NOT NULL DEFAULT '#ec4899',
          hero_title TEXT NOT NULL DEFAULT 'Ilustración de Autor, Prints & Merch Exclusivo',
          hero_subtitle TEXT NOT NULL DEFAULT 'Láminas de arte fine art, stickers holográficos, pines esmaltados y papelería ilustrada para alegrar tu día a día.',
          hero_image_url TEXT DEFAULT 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=1600&auto=format&fit=crop&q=80',
          hero_cta_text TEXT NOT NULL DEFAULT 'Explorar Tienda de Arte',
          hero_cta_link TEXT NOT NULL DEFAULT '/catalogo',
          heading_font TEXT NOT NULL DEFAULT 'Plus Jakarta Sans',
          body_font TEXT NOT NULL DEFAULT 'Inter',
          extended_config TEXT,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS heading_font TEXT NOT NULL DEFAULT 'Plus Jakarta Sans';`,
        `ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS body_font TEXT NOT NULL DEFAULT 'Inter';`,
        `ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS extended_config TEXT;`,
        `INSERT INTO site_settings (id, site_name, logo_color, hero_title, hero_subtitle, hero_image_url, hero_cta_text, hero_cta_link)
         VALUES (
           'default',
           'LUNNA DE COCO',
           '#ec4899',
           'Ilustración de Autor, Prints & Merch Exclusivo',
           'Láminas de arte fine art, stickers holográficos, pines esmaltados y papelería ilustrada para alegrar tu día a día.',
           'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=1600&auto=format&fit=crop&q=80',
           'Explorar Tienda de Arte',
           '/catalogo'
         ) ON CONFLICT (id) DO NOTHING;`,
        `CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          subtotal INTEGER,
          discount_code TEXT,
          discount_amount INTEGER NOT NULL DEFAULT 0,
          total INTEGER NOT NULL,
          customer_email TEXT,
          items_summary TEXT,
          items_json TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal INTEGER;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_code TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount INTEGER NOT NULL DEFAULT 0;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_name TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_street TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_ext_number TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_int_number TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_neighborhood TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_municipality TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_city TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_state TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_zip TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_references TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_lat DOUBLE PRECISION;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_lng DOUBLE PRECISION;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS location_source TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS mp_preference_id TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS mp_payment_id TEXT;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN NOT NULL DEFAULT false;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS telegram_notified_at TIMESTAMP;`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS telegram_notified_status TEXT;`,
        `CREATE TABLE IF NOT EXISTS payment_settings (
          id TEXT PRIMARY KEY DEFAULT 'default',
          mp_enabled BOOLEAN NOT NULL DEFAULT false,
          mp_mode TEXT NOT NULL DEFAULT 'production',
          mp_public_key TEXT,
          mp_access_token TEXT,
          mp_webhook_secret TEXT,
          storefront_url TEXT,
          statement_descriptor TEXT NOT NULL DEFAULT 'TIENDA ONLINE',
          binary_mode BOOLEAN NOT NULL DEFAULT false,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `CREATE TABLE IF NOT EXISTS ai_settings (
          id TEXT PRIMARY KEY DEFAULT 'default',
          ai_provider TEXT NOT NULL DEFAULT 'gemini',
          ai_api_key TEXT,
          ai_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
          ai_base_url TEXT,
          public_bot_enabled BOOLEAN NOT NULL DEFAULT false,
          admin_copilot_enabled BOOLEAN NOT NULL DEFAULT true,
          assistant_name TEXT NOT NULL DEFAULT 'Asistente de la Tienda',
          welcome_message TEXT NOT NULL DEFAULT '¡Hola! Puedo ayudarte con precios, catálogo, envíos y dudas sobre la tienda.',
          bot_tone TEXT NOT NULL DEFAULT 'amigable',
          business_rules TEXT,
          rate_limit_per_minute INTEGER NOT NULL DEFAULT 12,
          chatwoot_enabled BOOLEAN NOT NULL DEFAULT false,
          chatwoot_base_url TEXT,
          chatwoot_website_token TEXT,
          chatwoot_bot_mode BOOLEAN NOT NULL DEFAULT false,
          chatwoot_agent_bot_token TEXT,
          chatwoot_webhook_secret TEXT,
          chatwoot_fallback_message TEXT NOT NULL DEFAULT '¿Necesitas atención más específica? Conecta con nuestro equipo humano en Chatwoot.',
          telegram_enabled BOOLEAN NOT NULL DEFAULT false,
          telegram_bot_token TEXT,
          telegram_chat_id TEXT,
          telegram_notify_pending BOOLEAN NOT NULL DEFAULT true,
          seller_whatsapp_phone TEXT,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS chatwoot_bot_mode BOOLEAN NOT NULL DEFAULT false;`,
        `ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS chatwoot_agent_bot_token TEXT;`,
        `ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS chatwoot_webhook_secret TEXT;`,
        `CREATE TABLE IF NOT EXISTS discount_codes (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          description TEXT,
          discount_type TEXT NOT NULL DEFAULT 'percentage',
          discount_value INTEGER NOT NULL,
          min_purchase INTEGER NOT NULL DEFAULT 0,
          max_discount INTEGER,
          usage_limit INTEGER,
          used_count INTEGER NOT NULL DEFAULT 0,
          is_active BOOLEAN NOT NULL DEFAULT true,
          expires_at TIMESTAMP,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `CREATE TABLE IF NOT EXISTS media_items (
          id TEXT PRIMARY KEY,
          filename TEXT NOT NULL,
          original_name TEXT NOT NULL,
          url TEXT NOT NULL UNIQUE,
          mime_type TEXT NOT NULL DEFAULT 'image/webp',
          width INTEGER NOT NULL DEFAULT 800,
          height INTEGER NOT NULL DEFAULT 800,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          original_size_bytes INTEGER NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'web',
          show_in_gallery BOOLEAN NOT NULL DEFAULT false,
          grid_span TEXT NOT NULL DEFAULT '1x1',
          display_order INTEGER NOT NULL DEFAULT 0,
          title TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `CREATE TABLE IF NOT EXISTS gallery_settings (
          id TEXT PRIMARY KEY DEFAULT 'default',
          columns INTEGER NOT NULL DEFAULT 4,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );`,
        `INSERT INTO gallery_settings (id, columns) VALUES ('default', 4) ON CONFLICT (id) DO NOTHING;`,
        `CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);`,
        `CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);`,
        `CREATE INDEX IF NOT EXISTS idx_discount_codes_code ON discount_codes(code);`,
        `CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);`,
        `CREATE INDEX IF NOT EXISTS idx_media_items_created_at ON media_items(created_at DESC);`,
        `CREATE INDEX IF NOT EXISTS idx_media_items_gallery ON media_items(show_in_gallery, display_order);`,
        `INSERT INTO categories (id, name, slug, image_url, grid_span, display_order)
         SELECT * FROM (VALUES
           ('cat-prints-01', 'Prints & Láminas de Arte', 'prints-arte', '/seed/cat-prints.jpg', '2x2', 1),
           ('cat-stickers-02', 'Stickers & Papelería', 'stickers-papeleria', '/seed/cat-stickers.jpg', '2x1', 2),
           ('cat-acc-03', 'Pines & Llaveros Acrílicos', 'pines-llaveros', '/seed/cat-pines.jpg', '1x2', 3),
           ('cat-textil-04', 'Merch Textil & Totebags', 'merch-textil', 'https://images.unsplash.com/photo-1544816155-12df9643f363?w=900&auto=format&fit=crop&q=80', '2x1', 4),
           ('cat-orig-05', 'Obras Originales & Libretas', 'obras-originales', 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=900&auto=format&fit=crop&q=80', '1x1', 5)
         ) AS v(id, name, slug, image_url, grid_span, display_order)
         WHERE NOT EXISTS (SELECT 1 FROM categories LIMIT 1)
         ON CONFLICT (id) DO NOTHING;`,
        `INSERT INTO products (id, title, description, image_url, base_price, is_active, is_featured, category_id)
         SELECT * FROM (VALUES
           ('prod-print-jardin', 'Print Fine Art "El Jardín de los Recuerdos"', 'Lámina de ilustración impresa en papel algodón de 310g con tintas pigmentadas de archivo. Colores vibrantes de larga duración.', '/seed/prod-print-jardin.jpg', 18000, true, true, 'cat-prints-01'),
           ('prod-print-estrellas', 'Lámina de Autor "Cazadora de Estrellas"', 'Ilustración digital de atmósfera nocturna y fantasía botánica sobre papel texturizado Fine Art.', 'https://images.unsplash.com/photo-1578301978693-85fa9c0320b9?w=800&auto=format&fit=crop&q=80', 22000, true, true, 'cat-prints-01'),
           ('prod-pack-stickers', 'Pack de 6 Stickers Holográficos "Criaturas Mágicas"', 'Set de 6 adhesivos de vinilo grueso ultra-resistente al agua, raspaduras y sol UV. Brillo holográfico premium.', '/seed/prod-stickers-criaturas.jpg', 9500, true, true, 'cat-stickers-02'),
           ('prod-pin-corazon', 'Pin Metálico Esmaltado "Corazón Florecido" (Hard Enamel)', 'Broche metálico coleccionable de 3.5cm en esmalte duro pulido con baño en oro y tarjeta ilustrada de respaldo.', '/seed/prod-pin-corazon.jpg', 14000, true, true, 'cat-acc-03'),
           ('prod-llavero-zorro', 'Llavero Acrílico Translúcido Glitter "Zorro Astral"', 'Llavero de doble cara de acrílico resistente de 6.5cm con destellos glitter suspendidos y capa epóxica anti-rayas.', '/seed/prod-llavero-zorro.jpg', 12500, true, false, 'cat-acc-03'),
           ('prod-totebag-lectura', 'Totebag Ilustrada "Lectura Nocturna" (100% Algodón Pesado)', 'Bolsa de lona resistente de 320g con serigrafía artesanal duradera. Perfecta para libros, libretas y compras.', '/seed/prod-totebag-lectura.jpg', 28000, true, false, 'cat-textil-04'),
           ('prod-hoodie-eclipse', 'Hoodie Oversize Bordada "Eclipse Floral"', 'Sudadera con capucha en felpa perchada de 340g con bordado de alta densidad en el pecho y print dorsal.', 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=800&auto=format&fit=crop&q=80', 65000, true, false, 'cat-textil-04'),
           ('prod-sketchbook-autor', 'Sketchbook Tapa Dura "Pinceladas del Alma" (200g)', 'Cuaderno cosido a mano con 160 páginas en papel mix media libre de ácido. Ideal para gouache, tinta y acuarela.', '/seed/prod-sketchbook.jpg', 24000, true, false, 'cat-orig-05')
         ) AS v(id, title, description, image_url, base_price, is_active, is_featured, category_id)
         WHERE NOT EXISTS (SELECT 1 FROM products LIMIT 1)
         ON CONFLICT (id) DO NOTHING;`,
        `INSERT INTO discount_codes (id, code, description, discount_type, discount_value, min_purchase, max_discount, usage_limit, is_active)
         VALUES 
           ('disc-01', 'ARTE10', '10% de descuento de bienvenida en cualquier compra de arte', 'percentage', 10, 0, NULL, 500, true),
           ('disc-02', 'PRINTS20', '20% de descuento en pedidos mayores a $300 MXN', 'percentage', 20, 30000, 15000, 200, true),
           ('disc-03', 'REGALO50', '$50 MXN de regalo directo en compras mayores a $250 MXN', 'fixed', 5000, 25000, NULL, 100, true)
         ON CONFLICT (code) DO NOTHING;`,
      ];

      for (const stmt of statements) {
        try {
          await client.unsafe(stmt);
        } catch (stmtErr: any) {
          const code = stmtErr?.code || stmtErr?.cause?.code || stmtErr?.errno;
          if (
            code === 'CONNECT_TIMEOUT' ||
            code === 'ECONNREFUSED' ||
            code === 'ECONNRESET' ||
            String(stmtErr?.message || '').includes('ECONNRESET')
          ) {
            markDatabaseOffline();
            console.warn('No se pudo conectar a PostgreSQL (conexión reiniciada o apagada). Usando modo local rápido.');
            return;
          }
          console.warn('Aviso en paso de migración:', stmtErr);
        }
      }
      schemaEnsured = true;
    } catch (err) {
      markDatabaseOffline();
      console.error('Error asegurando esquema en PostgreSQL:', err);
    } finally {
      schemaPromise = null;
    }
  })();

  return schemaPromise;
}

export * from './schema';
export * from './cmsDataDir';
export * from './categoriesStore';
export * from './galleryStore';
export * from './paymentStore';
export * from './aiStore';
export * from './telegramNotifier';
export * from './aiEngine';
export * from './chatwootBot';
export * from './theme';
export { eq, ne, gt, gte, lt, lte, and, or, not, sql, desc, asc, inArray, isNull, isNotNull } from 'drizzle-orm';

