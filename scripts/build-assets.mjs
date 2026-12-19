// Готовит картинки для frontend из исходников в assets-src/ (запуск: npm run assets).
// В сборку попадают только WebP нужного размера: в 1.x обложка MSC весила 4,3 МБ при показе 240 px.
//
//   poster.webp   — капсула игры 2:3, 2× размера показа
//   backdrop.webp — арт шапки игры
//   scene.webp    — сильно размытая маленькая копия арта: фон темы «Жидкое стекло»
//                   (размытие заранее, без backdrop-filter — см. docs/design.md, «Стекло»)
//   logo.webp     — логотип без пустых полей
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (...parts) => join(root, 'assets-src', ...parts);
const out = (...parts) => join(root, 'frontend', ...parts);

const GAMES = [
  { id: 'bg3', poster: 'poster.png', backdrop: 'backdrop.jpg' },
  { id: 'mysummercar', poster: 'poster.png', backdrop: 'backdrop.png' },
];

async function write(pipeline, target) {
  await mkdir(dirname(target), { recursive: true });
  const info = await pipeline.toFile(target);
  console.log(
    `${target.slice(root.length + 1)}  ${info.width}×${info.height}  ${(info.size / 1024).toFixed(0)} КБ`,
  );
}

for (const game of GAMES) {
  const assets = (name) => out('games', game.id, 'assets', name);
  await write(
    sharp(src('games', game.id, game.poster))
      .resize(480, 720, { fit: 'cover', position: 'attention' })
      .webp({ quality: 84 }),
    assets('poster.webp'),
  );
  await write(
    sharp(src('games', game.id, game.backdrop))
      .resize({ width: 1920, withoutEnlargement: true })
      .webp({ quality: 80 }),
    assets('backdrop.webp'),
  );
  await write(
    sharp(src('games', game.id, game.backdrop))
      .resize(480, 270, { fit: 'cover' })
      .blur(18)
      .modulate({ saturation: 1.15 })
      .webp({ quality: 70 }),
    assets('scene.webp'),
  );
}

await write(
  sharp(src('brand', 'logo.png'))
    .trim({ threshold: 1 })
    .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 90 }),
  out('assets', 'brand', 'logo.webp'),
);
