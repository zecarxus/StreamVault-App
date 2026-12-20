import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'public/icon.svg');
const output = path.join(root, 'public');
const force = process.argv.includes('--force');

const targets = [
  { file: 'pwa-192x192.png', size: 192 },
  { file: 'pwa-512x512.png', size: 512 },
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'pwa-maskable-512x512.png', size: 512 },
];

const hasAllIcons = targets.every(({ file }) => {
  const fullPath = path.join(output, file);
  return fs.existsSync(fullPath) && fs.statSync(fullPath).size > 0;
});

if (hasAllIcons && !force) {
  console.log('StreamVault icons already exist; skipping regeneration.');
  process.exit(0);
}

try {
  const { default: sharp } = await import('sharp');

  const makeIcon = (size) =>
    sharp(source)
      .resize(size, size, { fit: 'contain' })
      .png()
      .toBuffer();

  await Promise.all(
    targets.map(async ({ file, size }) => {
      const buffer = await makeIcon(size);
      await sharp(buffer).toFile(path.join(output, file));
    }),
  );

  console.log('Generated StreamVault luxury TV icons.');
} catch (err) {
  if (hasAllIcons) {
    console.warn('Warning: could not regenerate icons, keeping existing PNGs:', err?.message || err);
    process.exit(0);
  }
  console.error('Failed to generate StreamVault icons:', err);
  process.exit(1);
}
