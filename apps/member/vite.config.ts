import { readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

import { validateBuildEnv } from './src/lib/envValidation.ts';
import { withPreviewOrigin } from './src/lib/previewHeaders.ts';

/** Fails `vite build` on a malformed VITE_* environment instead of silently falling back. */
function validateEnv(): Plugin {
  return {
    name: 'mdb-validate-env',
    apply: 'build',
    config(config, { mode }) {
      const raw = loadEnv(mode, config.envDir ?? process.cwd(), 'VITE_');
      const problems = validateBuildEnv(raw);
      if (problems.length > 0) {
        throw new Error(`Invalid build environment:\n - ${problems.join('\n - ')}`);
      }
    },
  };
}

/**
 * Start the first screen's late downloads with the HTML instead of after the entry script has run:
 *  - in a Supabase build, the adapter chunk (and what it imports): src/data/registry.ts loads it with a
 *    dynamic import that every Supabase build takes at startup, so it is a second round trip on a phone;
 *  - the two possible first pages, sign-in and home (about 25 kB gzip together), which the router
 *    would otherwise request only after the session check;
 *  - the Lato 400 font (body text), which the browser otherwise finds only after the CSS and first render.
 * Only <link> tags are added, so the CSP hash of the inline script in index.html does not change.
 */
const SUPABASE_ADAPTER = '/src/data/supabase/index.ts';
const FIRST_PAGES = [
  '/src/features/auth/pages/LoginPage.tsx',
  '/src/features/home/pages/HomePage.tsx',
];

let firstScreenModules = FIRST_PAGES;

function preloadFirstScreen(): Plugin {
  return {
    name: 'mdb-preload-first-screen',
    apply: 'build',
    configResolved(config) {
      // A mock build still contains the adapter chunk, but never loads it.
      const source: unknown = config.env.VITE_DATA_SOURCE;
      firstScreenModules = source === 'supabase' ? [SUPABASE_ADAPTER, ...FIRST_PAGES] : FIRST_PAGES;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return html;
        const tags: HtmlTagDescriptor[] = [];
        const files = new Set<string>();
        const visit = (fileName: string) => {
          if (files.has(fileName)) return;
          files.add(fileName);
          const out = bundle[fileName];
          if (out?.type === 'chunk') out.imports.forEach(visit);
        };
        for (const out of Object.values(bundle)) {
          const id = out.type === 'chunk' ? out.facadeModuleId?.replaceAll('\\', '/') : undefined;
          if (id && firstScreenModules.some((suffix) => id.endsWith(suffix))) visit(out.fileName);
        }
        for (const file of files) {
          if (html.includes(`/${file}"`)) continue;
          tags.push({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: `/${file}` },
            injectTo: 'head',
          });
        }
        const lato = Object.keys(bundle).find((file) => /\/lato-400-[\w-]+\.woff2$/.test(file));
        if (lato) {
          tags.push({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              crossorigin: true,
              href: `/${lato}`,
            },
            injectTo: 'head',
          });
        }
        return { html, tags };
      },
    },
  };
}

/**
 * Chunks the service worker does not precache, found from the bundle graph (every chunk the entry
 * reaches without entering one of these dynamic imports):
 *  - the /admin section (admin, access and sync pages and what only they import): almost every member
 *    is a teenager on a phone who never opens it;
 *  - Sentry (about 450 kB), in a build without VITE_SENTRY_DSN, where it never loads.
 * Admin pages load from the network when opened. If a deployment has replaced the file meanwhile, the
 * route's error boundary (RouteErrorFallback in src/components/layout/RouteView.tsx) shows the
 * "new version" page with a reload button, and the service worker's update toast appears.
 */
const ADMIN_PAGE = /\/src\/features\/(admin\/|access\/pages\/|sync\/pages\/)/;
const SENTRY = /\/node_modules\/@sentry\//;
const notPrecachedChunks = new Set<string>();

let sentryInBuild = false;

function findNotPrecachedChunks(): Plugin {
  return {
    name: 'mdb-not-precached-chunks',
    apply: 'build',
    configResolved(config) {
      const dsn: unknown = config.env.VITE_SENTRY_DSN;
      sentryInBuild = typeof dsn === 'string' && dsn.trim() !== '';
    },
    generateBundle(_options, bundle) {
      notPrecachedChunks.clear();
      const skip = (id: string) => ADMIN_PAGE.test(id) || (!sentryInBuild && SENTRY.test(id));
      const reachable = new Set<string>();
      const visit = (fileName: string) => {
        const out = bundle[fileName];
        if (reachable.has(fileName) || out?.type !== 'chunk') return;
        reachable.add(fileName);
        out.imports.forEach(visit);
        for (const target of out.dynamicImports) {
          const chunk = bundle[target];
          const id = chunk?.type === 'chunk' ? chunk.facadeModuleId?.replaceAll('\\', '/') : null;
          if (!id || !skip(id)) visit(target);
        }
      };
      for (const out of Object.values(bundle)) {
        if (out.type === 'chunk' && out.isEntry) visit(out.fileName);
      }
      for (const out of Object.values(bundle)) {
        if (out.type === 'chunk' && !reachable.has(out.fileName))
          notPrecachedChunks.add(out.fileName);
      }
    },
  };
}

/**
 * Security headers for `vite preview`, read from vercel.json (the production source of truth) so the
 * e2e suite runs under the same CSP as production. A CSP violation shows up as a console error.
 */
function previewSecurityHeaders(): Record<string, string> {
  const config = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, 'vercel.json'), 'utf8'),
  ) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const catchAll = config.headers.find((block) => block.source === '/(.*)');
  if (!catchAll) throw new Error('vercel.json has no "/(.*)" headers block');
  return Object.fromEntries(catchAll.headers.map(({ key, value }) => [key, value]));
}

/**
 * Vite configuration for My DeMolay Bulgaria.
 *
 * - `@/*` resolves to `src/*` (mirrored in tsconfig.json / tsconfig.app.json / vitest.config.ts).
 * - PWA: manifest + Workbox service worker (offline app shell). Icons are generated at build/dev time
 *   from the source image named in `pwa-assets.config.ts` (currently the DeMolay Bulgaria seal) —
 *   point it at approved DeMolay Bulgaria artwork to rebrand every icon.
 * - Preview serves the production security headers from vercel.json; Playwright previews on 4173
 *   (or $E2E_PORT, see playwright.config.ts).
 */
export default defineConfig({
  plugins: [
    validateEnv(),
    preloadFirstScreen(),
    findNotPrecachedChunks(),
    react(),
    tailwindcss(),
    VitePWA({
      // SHELL: the app registers the SW itself (src/features/shell/pwa/PwaUpdatePrompt.tsx via
      // `virtual:pwa-register/react`) and shows an "update available — Reload" toast.
      registerType: 'prompt',
      injectRegister: false,
      pwaAssets: {
        config: true,
        overrideManifestIcons: true,
        includeHtmlHeadLinks: true,
        // theme-color is managed at runtime by the ThemeProvider (light/dark) and index.html.
        injectThemeColor: false,
      },
      manifest: {
        id: '/',
        name: 'My DeMolay Bulgaria',
        short_name: 'My DeMolay',
        description:
          'The member area of DeMolay Bulgaria: news, events, the library and your chapter, in Bulgarian and English.',
        lang: 'bg',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        background_color: '#F5F7FA',
        // SHELL: same as index.html's <meta name="theme-color"> and THEME_COLORS.light in
        // src/lib/theme/theme.ts (the white app header); the ThemeProvider switches the meta to
        // #0e1b30 in dark mode at runtime.
        theme_color: '#ffffff',
        categories: ['education', 'productivity'],
      },
      workbox: {
        // App shell only (manifest + generated icons are added by the plugin). Brand images and
        // photos are cached at runtime so large originals do not bloat the install.
        globPatterns: ['**/*.{js,css,html,ico,svg,woff2}'],
        globIgnores: [
          'brand/**',
          'images/**',
          // The PDF reader (pdf.js, ~0.5 MB) loads on demand and needs the network anyway.
          'assets/pdfEngine-*.js',
          'assets/*-greek-*.woff2',
          'assets/*-vietnamese-*.woff2',
          // Bulgarian needs only the basic Cyrillic subset; the extended one still loads on demand.
          'assets/*-cyrillic-ext-*.woff2',
        ],
        // Admin-only and Sentry chunks (findNotPrecachedChunks above) load from the network when needed.
        manifestTransforms: [
          (entries) => ({
            manifest: entries.filter(
              (entry) => !notPrecachedChunks.has(entry.url.replace(/^\//, '')),
            ),
            warnings: [],
          }),
        ],
        navigateFallback: '/index.html',
        // SHELL: file-like paths (/offline.html, /docs/x.pdf …) and /api/ are not SPA routes.
        navigateFallbackDenylist: [/^\/api\//, /\/[^/?]+\.[a-z0-9]+$/i],
        cleanupOutdatedCaches: true,
        // M2j.5: the push, notificationclick and pushsubscriptionchange handlers (public/push-sw.js).
        importScripts: ['push-sw.js'],
        clientsClaim: true,
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          {
            // SHELL: navigations the SPA fallback does not handle (denylisted above) → network,
            // falling back to the precached bilingual public/offline.html when offline.
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkOnly',
            options: { precacheFallback: { fallbackURL: '/offline.html' } },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/brand/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'mdb-brand',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/images/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'mdb-images',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      // Database contracts and the SQLSTATE error table, shared with the supabase workspace.
      '@db': path.resolve(import.meta.dirname, '../../supabase'),
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
    strictPort: true,
    // The stack e2e suite passes its local Supabase origin (M4a decision 14); production is unchanged.
    headers: withPreviewOrigin(previewSecurityHeaders(), process.env.E2E_SUPABASE_ORIGIN),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Stable vendor chunks: better long-term caching and no >500 kB single bundle.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router|cookie-es)[\\/]/,
              priority: 40,
            },
            {
              name: 'ui',
              test: /node_modules[\\/](radix-ui|@radix-ui|vaul|sonner|cmdk|input-otp|react-day-picker|lucide-react|class-variance-authority|clsx|tailwind-merge|@floating-ui|react-remove-scroll[^\\/]*|aria-hidden)[\\/]/,
              priority: 30,
            },
            {
              name: 'data',
              test: /node_modules[\\/](@tanstack|zod|react-hook-form|@hookform)[\\/]/,
              priority: 20,
            },
            {
              name: 'i18n',
              test: /node_modules[\\/](i18next|react-i18next|date-fns|@date-fns)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
