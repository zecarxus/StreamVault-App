import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceSvg = path.join(root, 'public/icon.svg');
const resDir = path.join(root, 'android/app/src/main/res');

if (!fs.existsSync(sourceSvg)) {
  console.error('Missing source icon:', sourceSvg);
  process.exit(1);
}

const mipmaps = [
  { dir: 'mipmap-mdpi', launcher: 48, foreground: 108 },
  { dir: 'mipmap-hdpi', launcher: 72, foreground: 162 },
  { dir: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
  { dir: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
  { dir: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
];

const splashes = [
  { dir: 'drawable', width: 480, height: 320 },
  { dir: 'drawable-port-mdpi', width: 320, height: 480 },
  { dir: 'drawable-port-hdpi', width: 480, height: 800 },
  { dir: 'drawable-port-xhdpi', width: 720, height: 1280 },
  { dir: 'drawable-port-xxhdpi', width: 960, height: 1600 },
  { dir: 'drawable-port-xxxhdpi', width: 1280, height: 1920 },
  { dir: 'drawable-land-mdpi', width: 480, height: 320 },
  { dir: 'drawable-land-hdpi', width: 800, height: 480 },
  { dir: 'drawable-land-xhdpi', width: 1280, height: 720 },
  { dir: 'drawable-land-xxhdpi', width: 1600, height: 960 },
  { dir: 'drawable-land-xxxhdpi', width: 1920, height: 1280 },
];

const svgBuffer = fs.readFileSync(sourceSvg);

// Render legacy launcher, round launcher, and adaptive icon foreground for all densities
for (const { dir, launcher, foreground } of mipmaps) {
  const outDir = path.join(resDir, dir);
  fs.mkdirSync(outDir, { recursive: true });

  // Square launcher icon on obsidian background
  const squareBuf = await sharp({
    create: { width: launcher, height: launcher, channels: 4, background: { r: 12, g: 13, b: 16, alpha: 1 } },
  })
    .composite([{ input: await sharp(svgBuffer).resize(launcher, launcher).png().toBuffer(), gravity: 'centre' }])
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(outDir, 'ic_launcher.png'), squareBuf);

  // Round launcher icon with circular alpha mask
  const circleMask = Buffer.from(
    `<svg width="${launcher}" height="${launcher}"><circle cx="${launcher / 2}" cy="${launcher / 2}" r="${launcher / 2}" fill="#fff"/></svg>`,
  );
  const roundBuf = await sharp(squareBuf)
    .composite([{ input: circleMask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(outDir, 'ic_launcher_round.png'), roundBuf);

  // Adaptive icon foreground (72% inside safe zone so round/squircle masks never clip the gold frame)
  const innerSize = Math.round(foreground * 0.72);
  const fgIcon = await sharp(svgBuffer).resize(innerSize, innerSize).png().toBuffer();
  const fgBuf = await sharp({
    create: { width: foreground, height: foreground, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: fgIcon, gravity: 'centre' }])
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(outDir, 'ic_launcher_foreground.png'), fgBuf);
}

// Render dark obsidian launch splash screens matching StreamVault's cinema opening
for (const { dir, width, height } of splashes) {
  const outDir = path.join(resDir, dir);
  fs.mkdirSync(outDir, { recursive: true });
  const iconSize = Math.round(Math.min(width, height) * 0.28);
  const iconBuf = await sharp(svgBuffer).resize(iconSize, iconSize).png().toBuffer();
  const splashBuf = await sharp({
    create: { width, height, channels: 4, background: { r: 5, g: 5, b: 7, alpha: 1 } },
  })
    .composite([{ input: iconBuf, gravity: 'centre' }])
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(outDir, 'splash.png'), splashBuf);
}

// Update adaptive icon background color to match StreamVault's obsidian palette
const bgXmlPath = path.join(resDir, 'values/ic_launcher_background.xml');
fs.writeFileSync(
  bgXmlPath,
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0C0D10</color>\n</resources>\n`,
);

console.log('Generated StreamVault Android launcher icons and splash screens from public/icon.svg.');
