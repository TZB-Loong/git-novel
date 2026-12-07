// Local-only generator: run after adding or changing a cover.
// Requires Google Chrome and sharp; outputs public/og/<cover-dir>.png at 1200x630.
import { readdir, mkdir, stat, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';

const root = process.cwd();
const notesDir = path.join(root, 'src/assets/notes');
const outDir = path.join(root, 'public/og');
const tmpDir = path.join(os.tmpdir(), 'git-novel-og');
const chrome =
  process.env.CHROME_BIN ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

await mkdir(outDir, { recursive: true });
await mkdir(tmpDir, { recursive: true });

const entries = await readdir(notesDir, { withFileTypes: true });
let count = 0;

for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const src = path.join(notesDir, entry.name, 'cover.svg');
  try {
    await stat(src);
  } catch {
    continue;
  }

  const svg = await readFile(src, 'utf8');
  const size = svg.match(/width="(\d+)"\s+height="(\d+)"/);
  const width = size ? Number(size[1]) : 1200;
  const height = size ? Number(size[2]) : 630;
  const raw = path.join(tmpDir, `${entry.name}.png`);

  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--virtual-time-budget=3000',
      `--window-size=${width},${height}`,
      `--screenshot=${raw}`,
      `file://${src}`,
    ],
    { stdio: 'ignore' },
  );

  await sharp(raw)
    .resize(1200, 630, {
      fit: 'contain',
      background: { r: 5, g: 7, b: 12, alpha: 1 },
    })
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, `${entry.name}.png`));
  count += 1;
}

console.log(`[og] generated ${count} PNG covers in public/og`);
