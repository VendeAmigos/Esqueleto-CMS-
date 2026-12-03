import fs from 'node:fs';
import path from 'node:path';

/**
 * Resuelve el directorio privado `.cms-data` compartido entre Admin y Storefront.
 */
export function resolveCmsDataDir(): string {
  const cwd = process.cwd();
  const candidates = [
    process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : '',
    path.resolve(cwd, 'uploads'),
    path.resolve(cwd, '../../uploads'),
    path.resolve(cwd, '../uploads'),
  ].filter(Boolean);

  let baseUploads = path.resolve(cwd, 'uploads');
  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      baseUploads = dir;
      break;
    }
  }

  const privateDir = path.join(baseUploads, '.cms-data');
  try {
    if (!fs.existsSync(privateDir)) {
      fs.mkdirSync(privateDir, { recursive: true });
    }
  } catch {
    // ignore
  }
  return privateDir;
}
