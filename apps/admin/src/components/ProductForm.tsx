'use client';

import { useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createProduct, updateProduct } from '../actions/products';
import MediaPickerModal from './MediaPickerModal';

interface ModifierOption {
  id?: string;
  name: string;
  priceDelta: number; // En centavos
  isDefault?: boolean;
}

interface ModifierGroup {
  id?: string;
  name: string;
  type: 'single' | 'multiple';
  required: boolean;
  options: ModifierOption[];
}

interface ProductFormProps {
  categories: { id: string; name: string }[];
  initialData?: {
    id: string;
    title: string;
    description: string | null;
    imageUrl: string | null;
    galleryImages?: string[];
    basePrice: number; // En centavos
    categoryId: string | null;
    sku?: string | null;
    stock?: number;
    trackInventory?: boolean;
    isFeatured?: boolean;
    isActive?: boolean;
    modifiers: ModifierGroup[];
  };
  isEdit?: boolean;
}

export default function ProductForm({ categories, initialData, isEdit = false }: ProductFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState(initialData?.title || '');
  const [description, setDescription] = useState(initialData?.description || '');
  const [price, setPrice] = useState(initialData ? (initialData.basePrice / 100).toFixed(2) : '');
  const [categoryId, setCategoryId] = useState(initialData?.categoryId || '');
  const [sku, setSku] = useState(initialData?.sku || '');
  const [stock, setStock] = useState(String(initialData?.stock ?? 0));
  const [trackInventory, setTrackInventory] = useState(initialData?.trackInventory ?? false);
  const [imageUrl, setImageUrl] = useState(initialData?.imageUrl || '');
  const [galleryImages, setGalleryImages] = useState<string[]>(() => {
    const initialList = Array.isArray(initialData?.galleryImages) ? initialData.galleryImages : [];
    const primary = (initialData?.imageUrl || '').trim();
    const merged = primary ? [primary, ...initialList] : initialList;
    return Array.from(new Set(merged.filter(Boolean)));
  });
  const [galleryPickerOpen, setGalleryPickerOpen] = useState(false);
  const [photoStatusMessage, setPhotoStatusMessage] = useState('');
  const [manualUrlInput, setManualUrlInput] = useState('');
  const [isFeatured, setIsFeatured] = useState(initialData?.isFeatured || false);
  const [isActive, setIsActive] = useState(initialData?.isActive !== false);
  const [modifiers, setModifiers] = useState<ModifierGroup[]>(initialData?.modifiers || []);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Estados para Drag & Drop y Compresión de Imagen
  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [compressionStats, setCompressionStats] = useState<{
    originalSize: string;
    compressedSize: string;
    savingPercent: number;
  } | null>(null);
  const [manualUrlMode, setManualUrlMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Algoritmo de Compresión en el Navegador (Canvas a WebP optimizado)
  const compressImage = async (
    file: File
  ): Promise<{ blob: Blob; originalSize: number; compressedSize: number }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let { width, height } = img;
          const maxDimension = 1200; // Resolución estándar óptima para e-commerce

          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Canvas no soportado'));
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              if (blob) {
                resolve({
                  blob,
                  originalSize: file.size,
                  compressedSize: blob.size,
                });
              } else {
                reject(new Error('Error al comprimir imagen'));
              }
            },
            'image/webp',
            0.85 // Calidad óptima 85% WebP
          );
        };
        img.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject(new Error('Error al leer el archivo'));
      reader.readAsDataURL(file);
    });
  };

  const toSafeVtName = (url: string) => {
    let hash = 0;
    for (let i = 0; i < url.length; i++) {
      hash = ((hash << 5) - hash + url.charCodeAt(i)) | 0;
    }
    return `prod-photo-${Math.abs(hash).toString(36)}`;
  };

  const applyPhotoReorder = (updateFn: () => void, announcement: string) => {
    const canTransition =
      typeof document !== 'undefined' &&
      'startViewTransition' in document &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (canTransition) {
      (document as any).startViewTransition(() => {
        flushSync(updateFn);
      });
    } else {
      updateFn();
    }
    setPhotoStatusMessage(announcement);
  };

  const setCoverPhoto = (url: string, idx: number, total: number) => {
    applyPhotoReorder(
      () => {
        setImageUrl(url);
        setGalleryImages((prev) => [url, ...prev.filter((u) => u !== url)]);
      },
      `Foto ${idx + 1} establecida como portada principal, ${total} fotos en producto.`
    );
  };

  const movePhoto = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= galleryImages.length) return;
    const next = [...galleryImages];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    applyPhotoReorder(
      () => {
        setGalleryImages(next);
        setImageUrl(next[0] || '');
      },
      `Foto movida a la posición ${targetIdx + 1} de ${next.length}.${targetIdx === 0 ? ' Ahora es la portada principal.' : ''}`
    );
  };

  const removePhoto = (url: string, idx: number) => {
    const next = galleryImages.filter((u) => u !== url);
    applyPhotoReorder(
      () => {
        setGalleryImages(next);
        if (url === imageUrl) {
          setImageUrl(next[0] || '');
        }
        if (next.length === 0) {
          setCompressionStats(null);
        }
      },
      `Foto ${idx + 1} eliminada. ${next.length} ${next.length === 1 ? 'foto restante' : 'fotos restantes'}.`
    );
  };

  const handleAddManualUrl = () => {
    const clean = manualUrlInput.trim();
    if (!clean) return;
    if (!clean.startsWith('http://') && !clean.startsWith('https://') && !clean.startsWith('/')) {
      alert('Ingresa una URL válida que comience con https://, http:// o /');
      return;
    }
    const next = Array.from(new Set([...galleryImages, clean]));
    const assignedCover = !imageUrl.trim() ? clean : imageUrl;
    setGalleryImages(next);
    setImageUrl(assignedCover);
    setManualUrlInput('');
    setPhotoStatusMessage(
      `URL agregada. Total ${next.length} ${next.length === 1 ? 'foto' : 'fotos'} en producto.`
    );
  };

  const handleProcessFiles = async (fileList: FileList | File[]) => {
    const validFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      alert('Por favor selecciona al menos un archivo de imagen válido (JPG, PNG, WebP)');
      return;
    }

    try {
      setIsCompressing(true);
      setCompressionStats(null);

      let totalOriginal = 0;
      let totalCompressed = 0;
      const uploadedUrls: string[] = [];

      for (const file of validFiles) {
        // 1. Comprimir en cliente
        const { blob, originalSize, compressedSize } = await compressImage(file);
        totalOriginal += originalSize;
        totalCompressed += compressedSize;

        // 2. Subir imagen comprimida al servidor
        const formData = new FormData();
        formData.append('file', blob, 'imagen-producto.webp');

        const response = await fetch('/api/upload', {
          method: 'POST',
          body: formData,
        });

        if (!response.ok) {
          throw new Error(`Error al guardar "${file.name}" en el servidor`);
        }

        const data = await response.json();
        if (data?.url) {
          uploadedUrls.push(data.url);
        }
      }

      if (uploadedUrls.length > 0) {
        const merged = Array.from(new Set([...galleryImages, ...uploadedUrls]));
        setGalleryImages(merged);
        if (!imageUrl.trim() && merged[0]) {
          setImageUrl(merged[0]);
        }
        setPhotoStatusMessage(
          `${uploadedUrls.length} ${uploadedUrls.length === 1 ? 'imagen subida' : 'imágenes subidas'}. Total ${merged.length} en el producto.`
        );
      }

      // 3. Mostrar métricas de ahorro acumuladas
      const formatKB = (bytes: number) =>
        bytes > 1024 * 1024
          ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.round(bytes / 1024)} KB`;

      const savingPercent =
        totalOriginal > 0
          ? Math.max(0, Math.round(((totalOriginal - totalCompressed) / totalOriginal) * 100))
          : 0;

      setCompressionStats({
        originalSize: formatKB(totalOriginal),
        compressedSize: formatKB(totalCompressed),
        savingPercent,
      });
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Error al procesar las imágenes');
    } finally {
      setIsCompressing(false);
    }
  };

  // Drag and Drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleProcessFiles(files);
    }
  };

  // Funciones para gestionar Modificadores
  const addModifierGroup = () => {
    setModifiers([
      ...modifiers,
      {
        name: '',
        type: 'single',
        required: false,
        options: [{ name: 'Opción 1', priceDelta: 0, isDefault: true }],
      },
    ]);
  };

  const addPresetSizes = () => {
    setModifiers([
      ...modifiers,
      {
        name: 'Talla',
        type: 'single',
        required: true,
        options: [
          { name: 'Chica (CH)', priceDelta: 0, isDefault: true },
          { name: 'Mediana (M)', priceDelta: 0, isDefault: false },
          { name: 'Grande (G)', priceDelta: 0, isDefault: false },
          { name: 'Extra Grande (XG)', priceDelta: 3000, isDefault: false },
        ],
      },
    ]);
  };

  const addPresetColors = () => {
    setModifiers([
      ...modifiers,
      {
        name: 'Color',
        type: 'single',
        required: true,
        options: [
          { name: 'Negro', priceDelta: 0, isDefault: true },
          { name: 'Blanco', priceDelta: 0, isDefault: false },
          { name: 'Azul Marino', priceDelta: 0, isDefault: false },
        ],
      },
    ]);
  };

  const addPresetCustomization = () => {
    setModifiers([
      ...modifiers,
      {
        name: 'Personalización / Grabado',
        type: 'single',
        required: false,
        options: [
          { name: 'Estándar (Sin personalización)', priceDelta: 0, isDefault: true },
          { name: 'Iniciales grabadas', priceDelta: 5000, isDefault: false },
          { name: 'Nombre completo grabado', priceDelta: 9000, isDefault: false },
        ],
      },
    ]);
  };

  const addPresetExtras = () => {
    setModifiers([
      ...modifiers,
      {
        name: 'Complementos y Extras',
        type: 'multiple',
        required: false,
        options: [
          { name: 'Envoltura de Regalo con Moño', priceDelta: 3500, isDefault: false },
          { name: 'Garantía Extendida (1 año)', priceDelta: 12000, isDefault: false },
        ],
      },
    ]);
  };

  const removeModifierGroup = (index: number) => {
    setModifiers(modifiers.filter((_, i) => i !== index));
  };

  const updateModifierGroup = (index: number, field: keyof ModifierGroup, value: any) => {
    const updated = [...modifiers];
    updated[index] = { ...updated[index], [field]: value };
    setModifiers(updated);
  };

  const addOptionToGroup = (groupIndex: number) => {
    const updated = [...modifiers];
    updated[groupIndex].options.push({
      name: '',
      priceDelta: 0,
      isDefault: false,
    });
    setModifiers(updated);
  };

  const removeOptionFromGroup = (groupIndex: number, optionIndex: number) => {
    const updated = [...modifiers];
    updated[groupIndex].options = updated[groupIndex].options.filter((_, i) => i !== optionIndex);
    setModifiers(updated);
  };

  const updateOption = (
    groupIndex: number,
    optionIndex: number,
    field: keyof ModifierOption,
    value: any
  ) => {
    const updated = [...modifiers];
    const group = updated[groupIndex];
    group.options[optionIndex] = {
      ...group.options[optionIndex],
      [field]: value,
    };
    setModifiers(updated);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);

    const formData = new FormData();
    const coverImage = imageUrl.trim() || galleryImages[0] || '';
    const finalGallery = Array.from(new Set([coverImage, ...galleryImages].filter(Boolean)));
    formData.append('name', title);
    formData.append('description', description);
    formData.append('price', price);
    formData.append('category', categoryId);
    formData.append('sku', sku.trim());
    formData.append('stock', String(Math.max(0, Math.floor(Number(stock) || 0))));
    formData.append('trackInventory', trackInventory ? 'true' : 'false');
    formData.append('image', coverImage);
    formData.append('galleryImages', JSON.stringify(finalGallery));
    formData.append('isFeatured', isFeatured ? 'true' : 'false');
    formData.append('isActive', isActive ? 'true' : 'false');
    formData.append('modifiers', JSON.stringify(modifiers));

    try {
      const res =
        isEdit && initialData?.id
          ? await updateProduct(initialData.id, formData)
          : await createProduct(formData);

      if (!res?.success) {
        alert(res?.error || 'Error al guardar el producto');
        setIsSubmitting(false);
        return;
      }

      router.push('/productos');
      router.refresh();
    } catch (err: any) {
      alert(err.message || 'Error al guardar el producto');
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Columna Izquierda: Formulario de Edición */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-8">
          {/* 1. Datos Principales del Producto */}
          <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-5">
            <h2 className="text-lg font-bold text-gray-900 border-b border-gray-100 pb-3">
              Información Básica
            </h2>

        <div>
          <label htmlFor="title" className="block text-sm font-semibold text-gray-700">
            Nombre del Producto *
          </label>
          <input
            type="text"
            id="title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-gray-900 focus:border-black focus:ring-black sm:text-sm"
            placeholder="Ej. Playera Oversize Vintage"
          />
        </div>

        <div>
          <label htmlFor="description" className="block text-sm font-semibold text-gray-700">
            Descripción Detallada
          </label>
          <textarea
            id="description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-gray-900 focus:border-black focus:ring-black sm:text-sm"
            placeholder="Describe las características y materiales del producto..."
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="price" className="block text-sm font-semibold text-gray-700">
              Precio Base (MXN) *
            </label>
            <div className="relative mt-1 rounded-xl shadow-sm">
              <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-gray-500 font-medium sm:text-sm">
                $
              </span>
              <input
                type="number"
                step="0.01"
                id="price"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="block w-full rounded-xl border border-gray-300 pl-8 pr-14 py-2.5 text-gray-900 font-semibold focus:border-black focus:ring-black sm:text-sm"
                placeholder="0.00"
              />
              <span className="absolute inset-y-0 right-0 flex items-center pr-4 text-gray-400 sm:text-xs font-mono">
                MXN
              </span>
            </div>
            <p className="mt-1 text-xs text-gray-400">
              El precio inicial antes de aplicar modificadores opcionales.
            </p>
          </div>

          <div>
            <label htmlFor="category" className="block text-sm font-semibold text-gray-700">
              Categoría
            </label>
            <select
              id="category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-gray-900 focus:border-black focus:ring-black sm:text-sm"
            >
              <option value="">Selecciona una categoría...</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sku" className="block text-sm font-semibold text-gray-700">
              SKU / Código (Opcional)
            </label>
            <input
              id="sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Ej. LDC-TOTE-001"
              className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-black focus:ring-black sm:text-sm"
            />
          </div>

          <div>
            <label htmlFor="stock" className="block text-sm font-semibold text-gray-700">
              Existencias (Unidades en Inventario)
            </label>
            <input
              id="stock"
              type="number"
              min="0"
              step="1"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              placeholder="0"
              className="mt-1 block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-black focus:ring-black sm:text-sm"
            />
          </div>

          {/* Toggle de Control de Inventario */}
          <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-gray-900">Controlar Inventario (Stock)</span>
                {trackInventory ? (
                  <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    Stock Activo: {Math.max(0, Math.floor(Number(stock) || 0))}
                  </span>
                ) : (
                  <span className="bg-gray-200 text-gray-700 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    Sin Límite (Bajo Pedido)
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Al activarlo, la tienda mostrará &quot;Agotado&quot; cuando llegue a 0 y descontará existencias automáticamente al confirmar un pago.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={trackInventory}
                onChange={(e) => setTrackInventory(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-12 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600 shadow-inner"></div>
            </label>
          </div>

          {/* Toggle de Producto Destacado en Inicio */}
          <div className="md:col-span-2 bg-gradient-to-r from-amber-50 to-orange-50/50 border border-amber-200/80 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-amber-600" fill="currentColor" viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                <span className="text-sm font-bold text-gray-900">Destacar en la Página de Inicio</span>
                {isFeatured && (
                  <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    Destacado Activo
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Los productos destacados se exhibirán en la sección principal de la portada de la tienda para impulsar las ventas.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-12 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500 shadow-inner"></div>
            </label>
          </div>

          {/* Toggle de Producto Activo / Visible en Tienda */}
          <div className="md:col-span-2 bg-gray-50 border border-gray-200 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                <span className="text-sm font-bold text-gray-900">
                  {isActive ? 'Producto Activo y Visible en Tienda' : 'Producto Pausado (Oculto en Tienda)'}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Si lo desactivas, el producto se conservará en el CMS pero no aparecerá en el catálogo público ni podrá comprarse.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-12 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600 shadow-inner"></div>
            </label>
          </div>
        </div>

        {/* Zona de Imagen con Drag & Drop y Compresión Automática */}
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-sm font-semibold text-gray-700">
              Imágenes del Producto *
            </label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setGalleryPickerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                Elegir de la Galería ({galleryImages.length})
              </button>
              <button
                type="button"
                onClick={() => setManualUrlMode(!manualUrlMode)}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
              >
                {manualUrlMode ? '← Usar Drag & Drop / Compresión' : 'Ingresar URL manual'}
              </button>
            </div>
          </div>

          {!manualUrlMode ? (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleProcessFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />

              {/* Contenedor Drag & Drop múltiple */}
              <button
                type="button"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`w-full relative border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all duration-200 ${
                  isDragging
                    ? 'border-indigo-600 bg-indigo-50/50 scale-[1.01]'
                    : 'border-gray-300 hover:border-black bg-gray-50/50'
                }`}
              >
                {isCompressing ? (
                  <div className="py-6 flex flex-col items-center justify-center space-y-2">
                    <svg className="animate-spin h-8 w-8 text-indigo-600" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                    </svg>
                    <p className="text-sm font-semibold text-gray-800">
                      Optimizando y comprimiendo imágenes a WebP...
                    </p>
                    <p className="text-xs text-gray-400">
                      Reduciendo tamaño para máxima velocidad en tienda
                    </p>
                  </div>
                ) : (
                  <div className="py-4 flex flex-col items-center justify-center space-y-2">
                    <div className="h-12 w-12 rounded-full bg-white shadow-sm flex items-center justify-center text-gray-600">
                      <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </div>
                    <div>
                      <span className="text-sm font-bold text-gray-900">
                        Arrastra una o varias imágenes aquí
                      </span>{' '}
                      <span className="text-sm text-gray-500">o haz clic para explorar</span>
                    </div>
                    <p className="text-xs text-gray-400">
                      Compresión automática a WebP ultraligero • JPG, PNG o WebP hasta 20 MB
                    </p>
                  </div>
                )}
              </button>

              {/* Indicador de Ahorro y Optimización */}
              {compressionStats && (
                <div className="flex items-center gap-2 p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-800">
                  <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  <span>
                    <strong>¡Optimizada!</strong> Reducida de {compressionStats.originalSize} a{' '}
                    <strong>{compressionStats.compressedSize}</strong> (-{compressionStats.savingPercent}% de peso).
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor="manual-image-url" className="block text-xs font-medium text-gray-600">
                Pega una URL externa para agregarla a las fotos del producto
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  id="manual-image-url"
                  value={manualUrlInput}
                  onChange={(e) => setManualUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddManualUrl();
                    }
                  }}
                  className="block w-full rounded-xl border border-gray-300 px-4 py-2.5 text-gray-900 focus:border-black focus:ring-black sm:text-sm font-mono text-xs"
                  placeholder="https://images.unsplash.com/..."
                />
                <button
                  type="button"
                  onClick={handleAddManualUrl}
                  className="shrink-0 rounded-xl bg-black hover:bg-gray-800 text-white px-4 py-2.5 text-xs font-bold transition-colors"
                >
                  + Agregar foto
                </button>
              </div>
            </div>
          )}

          {/* Vista Previa de Portada + Galería Múltiple del Producto */}
          {(imageUrl || galleryImages.length > 0) && (
            <div className="mt-3 space-y-3">
              {imageUrl && (
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-16 w-16 overflow-hidden rounded-lg bg-gray-200 shrink-0 border border-gray-300">
                      <img
                        src={imageUrl}
                        alt="Portada principal del producto"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-900 truncate max-w-xs">
                        {imageUrl}
                      </p>
                      <p className="text-[11px] text-emerald-700 font-semibold">
                        ★ Portada principal activa ({galleryImages.length || 1} {galleryImages.length === 1 ? 'foto' : 'fotos'} en producto)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Quitar imagen portada actual"
                    onClick={() => removePhoto(imageUrl, 0)}
                    className="min-h-[28px] text-xs text-red-600 hover:text-red-800 font-semibold px-2.5 py-1.5 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                  >
                    Quitar
                  </button>
                </div>
              )}

              {galleryImages.length > 0 && (
                <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 space-y-2.5">
                  <p role="status" className="sr-only">
                    {photoStatusMessage}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-gray-700 block">
                        Fotos del producto ({galleryImages.length})
                      </span>
                      {galleryImages.length > 1 && (
                        <span className="text-[11px] text-gray-500">
                          Haz clic en cualquier foto o en &ldquo;Usar portada&rdquo; para elegir la portada del catálogo.
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setGalleryPickerOpen(true)}
                      className="min-h-[28px] text-[11px] font-bold text-indigo-600 hover:underline px-1"
                    >
                      + Agregar o quitar de galería
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                    {galleryImages.map((url, idx) => {
                      const isCover = url === imageUrl;
                      return (
                        <div
                          key={url}
                          style={{ viewTransitionName: toSafeVtName(url) } as React.CSSProperties}
                          className={`relative rounded-xl border p-1.5 bg-white transition-shadow ${
                            isCover ? 'border-black ring-2 ring-black/80 shadow-sm' : 'border-gray-200 hover:border-gray-400'
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={isCover}
                            aria-label={
                              isCover
                                ? `Foto ${idx + 1}, portada principal actual`
                                : `Elegir foto ${idx + 1} como portada principal`
                            }
                            onClick={() => {
                              if (!isCover) {
                                setCoverPhoto(url, idx, galleryImages.length);
                              }
                            }}
                            className="group relative block aspect-square w-full overflow-hidden rounded-lg bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 focus-visible:outline-offset-2"
                          >
                            <img
                              src={url}
                              alt={`Foto ${idx + 1} del producto${isCover ? ' (portada principal)' : ''}`}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            {isCover ? (
                              <span aria-hidden="true" className="absolute top-1.5 left-1.5 rounded-md bg-black/90 text-white text-[10px] font-bold px-1.5 py-0.5 shadow-xs">
                                ★ Portada
                              </span>
                            ) : (
                              <span aria-hidden="true" className="absolute inset-x-1.5 bottom-1.5 rounded-md bg-black/75 text-white text-[10px] font-semibold py-0.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                                Usar portada
                              </span>
                            )}
                          </button>

                          <div className="mt-1.5 flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1">
                              {galleryImages.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    aria-label={`Mover foto ${idx + 1} hacia la izquierda`}
                                    onClick={() => movePhoto(idx, -1)}
                                    className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-md border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    ←
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === galleryImages.length - 1}
                                    aria-label={`Mover foto ${idx + 1} hacia la derecha`}
                                    onClick={() => movePhoto(idx, 1)}
                                    className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-md border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    →
                                  </button>
                                </>
                              )}
                              {!isCover && (
                                <button
                                  type="button"
                                  aria-label={`Usar foto ${idx + 1} como portada principal`}
                                  onClick={() => setCoverPhoto(url, idx, galleryImages.length)}
                                  className="min-h-[28px] px-1.5 rounded-md text-[10px] font-bold text-indigo-700 hover:bg-indigo-50"
                                >
                                  Portada
                                </button>
                              )}
                            </div>

                            <button
                              type="button"
                              aria-label={`Quitar foto ${idx + 1} del producto`}
                              onClick={() => removePhoto(url, idx)}
                              className="min-h-[28px] min-w-[28px] px-1.5 rounded-md text-[10px] font-bold text-red-600 hover:bg-red-50"
                            >
                              Quitar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. Sección de Modificadores y Precios Modificables */}
      <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-gray-100 pb-4 gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900">
              Modificadores y Personalizaciones del Producto
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Aquí decides exactamente qué puede personalizar el cliente (tallas, colores, grabado, extras) y cuánto suma al precio.
            </p>
          </div>
          <button
            type="button"
            onClick={addModifierGroup}
            className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-black transition-colors shrink-0 shadow-xs"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            + Grupo en Blanco
          </button>
        </div>

        {/* Barra de Plantillas Rápidas */}
        <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-100/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
              <span>Plantillas Rápidas con 1 Clic:</span>
            </span>
            <span className="text-[11px] text-indigo-600">Se añadirán automáticamente al formulario</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={addPresetSizes}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/60 transition-colors shadow-2xs"
            >
              <span>+ Tallas (CH, M, G, XG)</span>
            </button>
            <button
              type="button"
              onClick={addPresetColors}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/60 transition-colors shadow-2xs"
            >
              <span>+ Colores (Negro, Blanco, Azul)</span>
            </button>
            <button
              type="button"
              onClick={addPresetCustomization}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/60 transition-colors shadow-2xs"
            >
              <span>+ Grabado Personalizado (+ $50 / $90)</span>
            </button>
            <button
              type="button"
              onClick={addPresetExtras}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/60 transition-colors shadow-2xs"
            >
              <span>+ Extras / Regalo (+ $35 / $120)</span>
            </button>
          </div>
        </div>

        {modifiers.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-gray-200 rounded-xl bg-gray-50/50">
            <p className="text-sm font-semibold text-gray-700">
              Este producto aún no tiene opciones personalizables.
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Usa las plantillas rápidas de arriba o haz clic en "+ Grupo en Blanco" para definir qué puede modificar el cliente.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {modifiers.map((group, groupIdx) => (
              <div
                key={groupIdx}
                className="p-5 rounded-2xl border border-gray-200 bg-gray-50/70 space-y-4"
              >
                {/* Cabecera del Grupo */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-3 border-b border-gray-200">
                  <div className="flex-1 w-full sm:w-auto">
                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1">
                      Nombre del Grupo #{groupIdx + 1}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Talla, Color, Extras, Molienda..."
                      value={group.name}
                      onChange={(e) => updateModifierGroup(groupIdx, 'name', e.target.value)}
                      className="block w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold bg-white text-gray-900 focus:border-black focus:ring-black"
                    />
                  </div>

                  <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end">
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">
                        Tipo de Selección
                      </label>
                      <select
                        value={group.type}
                        onChange={(e) => updateModifierGroup(groupIdx, 'type', e.target.value)}
                        className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-800"
                      >
                        <option value="single">Selección Única (Radio)</option>
                        <option value="multiple">Múltiple (Checkboxes)</option>
                      </select>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer pt-4">
                      <input
                        type="checkbox"
                        checked={group.required}
                        onChange={(e) => updateModifierGroup(groupIdx, 'required', e.target.checked)}
                        className="rounded text-black focus:ring-black h-4 w-4"
                      />
                      Obligatorio
                    </label>

                    <button
                      type="button"
                      onClick={() => removeModifierGroup(groupIdx)}
                      className="text-red-500 hover:text-red-700 p-1.5 hover:bg-red-50 rounded-lg transition-colors pt-4"
                      title="Eliminar grupo"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Lista de Opciones dentro del Grupo */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    Opciones y Ajustes de Precio (en MXN)
                  </div>

                  {group.options.map((opt, optIdx) => (
                    <div
                      key={optIdx}
                      className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 bg-white p-3 rounded-xl border border-gray-200"
                    >
                      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                        <input
                          type="text"
                          required
                          placeholder="Nombre de la opción (ej. Grande (L), Leche de Almendras)"
                          value={opt.name}
                          onChange={(e) => updateOption(groupIdx, optIdx, 'name', e.target.value)}
                          className="block w-full rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-900 focus:border-black focus:ring-black"
                        />
                      </div>

                      <div className="w-28 sm:w-32 shrink-0">
                        <div className="relative rounded-lg shadow-sm">
                          <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 text-gray-400 text-xs">
                            +$
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={(opt.priceDelta / 100).toFixed(2)}
                            onChange={(e) => {
                              const cents = Math.round((parseFloat(e.target.value) || 0) * 100);
                              updateOption(groupIdx, optIdx, 'priceDelta', cents);
                            }}
                            className="block w-full rounded-lg border border-gray-200 pl-7 pr-2 py-1.5 text-sm font-mono text-gray-900 focus:border-black focus:ring-black"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={opt.isDefault || false}
                          onChange={(e) => updateOption(groupIdx, optIdx, 'isDefault', e.target.checked)}
                          className="rounded text-black focus:ring-black h-4 w-4"
                        />
                        <span>Default</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => removeOptionFromGroup(groupIdx, optIdx)}
                        className="text-gray-400 hover:text-red-500 p-1 rounded-md"
                        title="Eliminar opción"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => addOptionToGroup(groupIdx)}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 p-1"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Añadir Opción al Grupo
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

          {/* Botones de Acción */}
          <div className="flex items-center justify-end space-x-4 border-t border-gray-200 pt-6">
            <Link
              href="/productos"
              className="rounded-xl px-5 py-2.5 text-sm font-semibold text-gray-600 hover:text-gray-900 transition-colors"
            >
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={isSubmitting || isCompressing}
              className="inline-flex justify-center items-center rounded-xl bg-black px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-gray-800 focus:outline-none transition-all disabled:opacity-50"
            >
              {isSubmitting ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Crear Producto'}
            </button>
          </div>
        </div>

        {/* Columna Derecha: Vista Previa en Vivo */}
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-8 space-y-4">
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Vista Previa en Tienda
              </span>
              {isFeatured && (
                <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="h-3 w-3 text-amber-700" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" /></svg>
                  Destacado
                </span>
              )}
            </div>

            <div className="rounded-2xl overflow-hidden border border-gray-200 bg-white shadow-xs">
              <div className="aspect-square w-full bg-gray-100 relative overflow-hidden">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={title || 'Vista previa'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center text-gray-400 text-xs">
                    Sin imagen seleccionada
                  </div>
                )}
                {categoryId && (
                  <span className="absolute top-3 left-3 bg-white/90 backdrop-blur-xs px-2.5 py-1 rounded-full text-[11px] font-semibold text-gray-800 shadow-xs">
                    {categories.find((c) => c.id === categoryId)?.name || 'Categoría'}
                  </span>
                )}
                {galleryImages.length > 1 && (
                  <span className="absolute bottom-3 right-3 bg-black/80 text-white px-2.5 py-0.5 rounded-full text-[10px] font-bold shadow-xs">
                    1/{galleryImages.length} fotos
                  </span>
                )}
              </div>
              <div className="p-4 space-y-2">
                <h3 className="font-bold text-gray-900 text-base line-clamp-2">
                  {title || 'Nombre del Producto'}
                </h3>
                <p className="text-xs text-gray-500 line-clamp-2">
                  {description || 'La descripción del producto aparecerá aquí...'}
                </p>
                <div className="pt-2 flex items-center justify-between border-t border-gray-100">
                  <span className="text-lg font-extrabold text-gray-900">
                    ${price ? Number(price).toFixed(2) : '0.00'}{' '}
                    <span className="text-xs font-normal text-gray-500">MXN</span>
                  </span>
                  <span className="text-xs font-semibold bg-black text-white px-3 py-1.5 rounded-lg">
                    Agregar
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <MediaPickerModal
        open={galleryPickerOpen}
        multiple={true}
        selectedUrls={galleryImages}
        title="Seleccionar fotografías y portada del producto"
        onClose={() => setGalleryPickerOpen(false)}
        onConfirm={(urls) => {
          setGalleryImages(urls);
          setImageUrl(urls[0] || '');
          setPhotoStatusMessage(
            urls.length > 0
              ? `${urls.length} fotografías guardadas en selección; la foto 1 es la portada principal.`
              : 'Se quitaron las fotografías del producto.'
          );
        }}
      />
    </form>
  );
}
