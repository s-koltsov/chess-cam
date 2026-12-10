import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as {
  version?: string;
};
const appVersion = pkg.version || '1.2.0';

export default defineConfig(({command}) => {
  const pwaBase = command === 'build' ? './' : '/';

  return {
    base: pwaBase,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __IS_BUILD__: JSON.stringify(command === 'build'),
    },
    build: {
      rollupOptions: {
        output: {
          entryFileNames: `assets/v${appVersion}-[name]-[hash].js`,
          chunkFileNames: `assets/v${appVersion}-[name]-[hash].js`,
          assetFileNames: `assets/v${appVersion}-[name]-[hash][extname]`,
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        filename: `sw-v${appVersion}.js`,
        includeAssets: [],
        manifest: {
          id: pwaBase,
          name: 'ШахКамера — Запись живых партий',
          short_name: 'ШахКамера',
          description:
            'Распознавание живых шахматных партий через камеру телефона, запись ходов в PGN и экспорт в Lichess.',
          theme_color: '#14532D',
          background_color: '#F7F7F5',
          display: 'standalone',
          orientation: 'portrait-primary',
          lang: 'ru',
          start_url: pwaBase,
          scope: pwaBase,
          icons: [
            {
              src: `${pwaBase}pwa-192x192.png?v=${appVersion}`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${pwaBase}pwa-512x512.png?v=${appVersion}`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${pwaBase}pwa-maskable-512x512.png?v=${appVersion}`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: null,
          ignoreURLParametersMatching: [/^v$/],
          globPatterns: ['**/*.{js,css,ico,png,svg,jpg,woff,woff2}'],
          globIgnores: ['**/index.html', '**/aistudio/**', 'src/assets/**'],
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'html-navigation-cache',
                networkTimeoutSeconds: 3,
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /api\.php|\/api\//i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
