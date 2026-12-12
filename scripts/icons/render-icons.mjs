// Render the PNG icons and favicon.ico from frontend/public/*.svg with Chromium.
//   cd e2e && node ../scripts/icons/render-icons.mjs        (needs ImageMagick `convert` for the .ico)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require('@playwright/test'));
}

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'public');
const jobs = [
  ['icon.svg', 'icon-192.png', 192, false],
  ['icon.svg', 'icon-512.png', 512, false],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512, false],
  ['icon-maskable.svg', 'apple-touch-icon.png', 180, false],
  ['favicon.svg', 'favicon-16.png', 16, false],
  ['favicon.svg', 'favicon-32.png', 32, false],
  ['favicon.svg', 'favicon-48.png', 48, false],
  ['badge.svg', 'badge-96.png', 96, true],
];

const browser = await chromium.launch();
for (const [src, out, size, transparent] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const svg = readFileSync(join(pub, src), 'utf8');
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  writeFileSync(join(pub, out), await page.screenshot({ omitBackground: transparent || src === 'icon.svg' || src === 'favicon.svg' }));
  await page.close();
}
await browser.close();

const tmp = mkdtempSync(join(tmpdir(), 'ico-'));
for (const s of [16, 32, 48]) writeFileSync(join(tmp, `${s}.png`), readFileSync(join(pub, `favicon-${s}.png`)));
execFileSync('convert', [join(tmp, '16.png'), join(tmp, '32.png'), join(tmp, '48.png'), join(pub, 'favicon.ico')]);
