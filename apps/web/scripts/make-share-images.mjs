// Draws public/share-{bg,en}.png (1200×630) from the brand assets and the interface texts.
// Run after either changes: node apps/web/scripts/make-share-images.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { chromium } from '@playwright/test';

const web = path.join(import.meta.dirname, '..');
const brand = path.join(web, '../../packages/brand');
const require = createRequire(import.meta.url);
const data = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`;

const logo = data(path.join(brand, 'logos/demolay-international-logo.png'), 'image/png');
const lato = (weight) => data(path.join(brand, `fonts/lato/lato-${weight}.woff2`), 'font/woff2');
const bebas = data(
  require.resolve('@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2'),
  'font/woff2',
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const lang of ['bg', 'en']) {
  const t = JSON.parse(readFileSync(path.join(web, `src/i18n/${lang}.json`), 'utf8'));
  // Bebas Neue has no Cyrillic: Bulgarian uses Lato Black (docs/DESIGN-SYSTEM.md §4).
  const display = lang === 'bg' ? "900 76px 'Lato'" : "400 112px 'Bebas'";
  await page.setContent(`<!doctype html><html lang="${lang}"><style>
    @font-face { font-family: 'Lato'; font-weight: 400; src: url(${lato(400)}); }
    @font-face { font-family: 'Lato'; font-weight: 900; src: url(${lato(900)}); }
    @font-face { font-family: 'Bebas'; src: url(${bebas}); }
    body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; padding: 72px 80px;
      background: #1e4488; color: #fff; font-family: 'Lato'; display: flex; flex-direction: column; }
    .plate { background: #fff; border-radius: 12px; padding: 20px 24px; align-self: flex-start; }
    .plate img { width: 340px; display: block; }
    h1 { font: ${display}; text-transform: uppercase; letter-spacing: 0.04em; margin: auto 0 16px; }
    p { font-size: 34px; margin: 0 0 40px; }
    .bars { display: flex; gap: 12px; } .bars i { width: 12px; height: 48px; background: #ffcf00; }
  </style><div class="plate"><img src="${logo}" alt=""></div>
  <h1>${t.common.siteName}</h1><p>${t.footer.tagline}</p>
  <div class="bars">${'<i></i>'.repeat(7)}</div></html>`);
  await page.waitForFunction('document.fonts.status === "loaded"');
  await page.screenshot({ path: path.join(web, `public/share-${lang}.png`) });
}
await browser.close();
