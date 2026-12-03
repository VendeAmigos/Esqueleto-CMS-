import { relations, type InferSelectModel, type InferInsertModel } from 'drizzle-orm';
import { pgTable, text, integer, boolean, timestamp, doublePrecision } from 'drizzle-orm/pg-core';

// ==========================================
// 1. Tabla: users
// ==========================================
export const users = pgTable('users', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('customer'), // 'admin' | 'customer'
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 2. Tabla: categories
// ==========================================
export const categories = pgTable('categories', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  imageUrl: text('image_url'),
  gridSpan: text('grid_span').notNull().default('col-1'), // 'col-1' | 'col-2' | 'tall' | 'large'
  displayOrder: integer('display_order').notNull().default(0),
});

// ==========================================
// 3. Tabla: products
// ==========================================
export const products = pgTable('products', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  title: text('title').notNull(),
  description: text('description'),
  imageUrl: text('image_url'),
  galleryImagesJson: text('gallery_images_json'),
  basePrice: integer('base_price').notNull(), // Almacenado en centavos (ej: 29900 = $299.00 MXN)
  sku: text('sku'),
  stock: integer('stock').notNull().default(0),
  trackInventory: boolean('track_inventory').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  isFeatured: boolean('is_featured').notNull().default(false), // Producto destacado en portada
  categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 3b. Tabla: site_settings (Configuración visual y de marca de la tienda)
// ==========================================
export const siteSettings = pgTable('site_settings', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => 'default'),
  siteName: text('site_name').notNull().default('ESQUELETO'),
  logoSvg: text('logo_svg'), // Código SVG personalizado para el logo
  logoColor: text('logo_color').notNull().default('#4f46e5'), // Color HEX del logo / marca
  heroTitle: text('hero_title').notNull().default('Velocidad extrema. Control total en Docker.'),
  heroSubtitle: text('hero_subtitle').notNull().default('E-commerce Open Source Plug & Play de alto rendimiento con catálogo interactivo y checkout seguro.'),
  heroImageUrl: text('hero_image_url').default('https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1600&q=80'),
  heroCtaText: text('hero_cta_text').notNull().default('Explorar Catálogo'),
  heroCtaLink: text('hero_cta_link').notNull().default('/catalogo'),
  headingFont: text('heading_font').notNull().default('Plus Jakarta Sans'),
  bodyFont: text('body_font').notNull().default('Inter'),
  extendedConfig: text('extended_config'),
  updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 4. Tabla: product_modifiers (Grupos de Modificadores para cada producto)
// ==========================================
export const productModifiers = pgTable('product_modifiers', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), // Ej: "Talla", "Color", "Extras", "Tipo de Leche"
  type: text('type').notNull().default('single'), // 'single' (radio/select) o 'multiple' (checkboxes)
  required: boolean('required').notNull().default(false),
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 5. Tabla: modifier_options (Opciones con precios modificables)
// ==========================================
export const modifierOptions = pgTable('modifier_options', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  modifierId: text('modifier_id')
    .notNull()
    .references(() => productModifiers.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), // Ej: "Grande (L)", "Extra Queso", "Vainilla"
  priceDelta: integer('price_delta').notNull().default(0), // Diferencia en centavos (+2000 = +$20.00 MXN)
  isDefault: boolean('is_default').notNull().default(false),
});

// ==========================================
// 6. Tabla: product_variants (Variantes / SKU)
// ==========================================
export const productVariants = pgTable('product_variants', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  sku: text('sku').notNull().unique(),
  price: integer('price').notNull(), // Centavos
  stock: integer('stock').notNull().default(0),
});

// ==========================================
// 7. Tabla: orders
// ==========================================
export const orders = pgTable('orders', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'shipped' | 'cancelled'
  subtotal: integer('subtotal'), // En centavos
  discountCode: text('discount_code'), // Código aplicado (ej. "ILUSTRA10")
  discountAmount: integer('discount_amount').notNull().default(0), // Monto descontado en centavos
  total: integer('total').notNull(), // En centavos (subtotal - discountAmount)
  customerEmail: text('customer_email'),
  itemsSummary: text('items_summary'), // Resumen legible
  itemsJson: text('items_json'), // Detalle estructurado de productos y modificadores
  // --- Datos de contacto y envío ---
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'), // 10 dígitos (México)
  shippingStreet: text('shipping_street'),
  shippingExtNumber: text('shipping_ext_number'),
  shippingIntNumber: text('shipping_int_number'),
  shippingNeighborhood: text('shipping_neighborhood'), // Colonia / asentamiento
  shippingMunicipality: text('shipping_municipality'),
  shippingCity: text('shipping_city'),
  shippingState: text('shipping_state'),
  shippingZip: text('shipping_zip'),
  shippingReferences: text('shipping_references'), // Fachada, entre calles, etc.
  shippingLat: doublePrecision('shipping_lat'),
  shippingLng: doublePrecision('shipping_lng'),
  locationSource: text('location_source'), // 'gps' | 'map' | 'zip'
  mpPreferenceId: text('mp_preference_id'), // ID de preferencia de Mercado Pago
  mpPaymentId: text('mp_payment_id'), // ID del pago confirmado en Mercado Pago
  stockDeducted: boolean('stock_deducted').notNull().default(false),
  telegramNotifiedAt: timestamp('telegram_notified_at'),
  telegramNotifiedStatus: text('telegram_notified_status'),
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 7b. Tabla: payment_settings (Configuración de Pasarela de Pagos por Tienda / POS)
// ==========================================
export const paymentSettings = pgTable('payment_settings', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => 'default'),
  mpEnabled: boolean('mp_enabled').notNull().default(false),
  mpMode: text('mp_mode').notNull().default('production'), // 'sandbox' | 'production'
  mpPublicKey: text('mp_public_key'),
  mpAccessToken: text('mp_access_token'),
  mpWebhookSecret: text('mp_webhook_secret'),
  storefrontUrl: text('storefront_url'),
  statementDescriptor: text('statement_descriptor').notNull().default('TIENDA ONLINE'),
  binaryMode: boolean('binary_mode').notNull().default(false),
  updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 7c. Tabla: ai_settings (Bots de IA, Telegram del Propietario y Chatwoot)
// ==========================================
export const aiSettings = pgTable('ai_settings', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => 'default'),
  aiProvider: text('ai_provider').notNull().default('gemini'), // 'gemini' | 'openai' | 'groq' | 'custom'
  aiApiKey: text('ai_api_key'),
  aiModel: text('ai_model').notNull().default('gemini-2.5-flash'),
  aiBaseUrl: text('ai_base_url'),
  publicBotEnabled: boolean('public_bot_enabled').notNull().default(false),
  adminCopilotEnabled: boolean('admin_copilot_enabled').notNull().default(true),
  assistantName: text('assistant_name').notNull().default('Asistente de la Tienda'),
  welcomeMessage: text('welcome_message')
    .notNull()
    .default('¡Hola! Puedo ayudarte con precios, catálogo, envíos y dudas sobre la tienda.'),
  botTone: text('bot_tone').notNull().default('amigable'), // 'amigable' | 'profesional' | 'breve'
  businessRules: text('business_rules'),
  rateLimitPerMinute: integer('rate_limit_per_minute').notNull().default(12),
  // Handoff humano y Agent Bot nativo con Chatwoot
  chatwootEnabled: boolean('chatwoot_enabled').notNull().default(false),
  chatwootBaseUrl: text('chatwoot_base_url'),
  chatwootWebsiteToken: text('chatwoot_website_token'),
  chatwootBotMode: boolean('chatwoot_bot_mode').notNull().default(false),
  chatwootAgentBotToken: text('chatwoot_agent_bot_token'),
  chatwootWebhookSecret: text('chatwoot_webhook_secret'),
  chatwootFallbackMessage: text('chatwoot_fallback_message')
    .notNull()
    .default('¿Necesitas atención más específica? Conecta con nuestro equipo humano en Chatwoot.'),
  // Notificaciones de órdenes al propietario vía Telegram
  telegramEnabled: boolean('telegram_enabled').notNull().default(false),
  telegramBotToken: text('telegram_bot_token'),
  telegramChatId: text('telegram_chat_id'),
  telegramNotifyPending: boolean('telegram_notify_pending').notNull().default(true),
  sellerWhatsappPhone: text('seller_whatsapp_phone'),
  updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 8. Tabla: discount_codes (Cupones y Códigos de Descuento)
// ==========================================
export const discountCodes = pgTable('discount_codes', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  code: text('code').notNull().unique(), // Ej: "ILUSTRA10", "STICKERSFREE"
  description: text('description'), // Ej: "10% de bienvenida para coleccionistas"
  discountType: text('discount_type').notNull().default('percentage'), // 'percentage' | 'fixed'
  discountValue: integer('discount_value').notNull(), // Si %: 15 = 15%. Si fixed: centavos (5000 = $50.00 MXN)
  minPurchase: integer('min_purchase').notNull().default(0), // Compra mínima en centavos
  maxDiscount: integer('max_discount'), // Descuento máximo tope en centavos (para %)
  usageLimit: integer('usage_limit'), // Límite total de canjes (null = ilimitado)
  usedCount: integer('used_count').notNull().default(0), // Usos acumulados
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// 9. Galería Multimedia & Layout Editorial
// ==========================================
export const mediaItems = pgTable('media_items', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  filename: text('filename').notNull(),
  originalName: text('original_name').notNull(),
  url: text('url').notNull().unique(),
  mimeType: text('mime_type').notNull().default('image/webp'),
  width: integer('width').notNull().default(800),
  height: integer('height').notNull().default(800),
  sizeBytes: integer('size_bytes').notNull().default(0),
  originalSizeBytes: integer('original_size_bytes').notNull().default(0),
  source: text('source').notNull().default('web'), // 'web' | 'ftp' | 'existing'
  showInGallery: boolean('show_in_gallery').notNull().default(false),
  gridSpan: text('grid_span').notNull().default('1x1'),
  displayOrder: integer('display_order').notNull().default(0),
  title: text('title'),
  createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
});

export const gallerySettings = pgTable('gallery_settings', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => 'default'),
  columns: integer('columns').notNull().default(4), // 3 | 4 | 5
  updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
});

// ==========================================
// Relaciones (Drizzle Relations)
// ==========================================
export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  modifiers: many(productModifiers),
  variants: many(productVariants),
}));

export const productModifiersRelations = relations(productModifiers, ({ one, many }) => ({
  product: one(products, {
    fields: [productModifiers.productId],
    references: [products.id],
  }),
  options: many(modifierOptions),
}));

export const modifierOptionsRelations = relations(modifierOptions, ({ one }) => ({
  modifier: one(productModifiers, {
    fields: [modifierOptions.modifierId],
    references: [productModifiers.id],
  }),
}));

export const productVariantsRelations = relations(productVariants, ({ one }) => ({
  product: one(products, {
    fields: [productVariants.productId],
    references: [products.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
}));

// ==========================================
// Tipos TypeScript
// ==========================================
export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;

export type Category = InferSelectModel<typeof categories>;
export type NewCategory = InferInsertModel<typeof categories>;

export type Product = InferSelectModel<typeof products>;
export type NewProduct = InferInsertModel<typeof products>;

export type ProductModifier = InferSelectModel<typeof productModifiers>;
export type NewProductModifier = InferInsertModel<typeof productModifiers>;

export type ModifierOption = InferSelectModel<typeof modifierOptions>;
export type NewModifierOption = InferInsertModel<typeof modifierOptions>;

export type ProductVariant = InferSelectModel<typeof productVariants>;
export type NewProductVariant = InferInsertModel<typeof productVariants>;

export type Order = InferSelectModel<typeof orders>;
export type NewOrder = InferInsertModel<typeof orders>;

export type SiteSettings = InferSelectModel<typeof siteSettings>;
export type NewSiteSettings = InferInsertModel<typeof siteSettings>;

export type DiscountCode = InferSelectModel<typeof discountCodes>;
export type NewDiscountCode = InferInsertModel<typeof discountCodes>;

export type PaymentSettings = InferSelectModel<typeof paymentSettings>;
export type NewPaymentSettings = InferInsertModel<typeof paymentSettings>;

export type AiSettings = InferSelectModel<typeof aiSettings>;
export type NewAiSettings = InferInsertModel<typeof aiSettings>;

export type MediaItem = InferSelectModel<typeof mediaItems>;
export type NewMediaItem = InferInsertModel<typeof mediaItems>;

export type GallerySettings = InferSelectModel<typeof gallerySettings>;
export type NewGallerySettings = InferInsertModel<typeof gallerySettings>;
