import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { buildCatalog } from './scripts/build-catalog.mjs';

buildCatalog(fileURLToPath(new URL('.', import.meta.url)));

// Tells public/theme-init.js which hashed files a catalog or book page will need, so
// they are requested together with the main bundle instead of after it has run.
function pagePreloads() {
  let base = '/';
  return {
    name: 'nk-page-preloads',
    apply: 'build',
    configResolved(config) { base = config.base; },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const files = Object.values(bundle);
        const data = files.find((f) => f.type === 'asset' && f.names?.includes('catalog.json'));
        const page = (name) => {
          const chunk = files.find((f) => f.type === 'chunk' && f.facadeModuleId?.endsWith(`/src/pages/${name}.vue`));
          if (!chunk) return [];
          const js = [chunk.fileName, ...chunk.imports].filter((f) => !html.includes(f));
          const css = js.flatMap((f) => [...(bundle[f]?.viteMetadata?.importedCss || [])]).filter((f) => !html.includes(f));
          return [...new Set([...js, ...css])];
        };
        const content = JSON.stringify({ data: data?.fileName, catalog: page('Catalog'), book: page('BookDetail') });
        // The fonts every page needs: with them the first text is laid out once, not twice.
        // They stand after the scripts, which must not wait for them.
        const fonts = files
          .filter((f) => f.type === 'asset' && f.names?.some((n) => /^(manrope|montserrat)-(latin|cyrillic)-wght-normal\.woff2$/.test(n)))
          .map((f) => `<link rel="preload" as="font" type="font/woff2" fetchpriority="low" crossorigin href="${base}${f.fileName}" />\n  `);
        // Before theme-init.js, which reads the list.
        return html.replace('<script src=', `<meta name="nk-preload" content='${content}' />\n    <script src=`)
          .replace('</head>', `  ${fonts.join('')}</head>`);
      },
    },
  };
}

// Absolute asset paths: with './' a page opened directly at /book/<title> loaded
// /book/assets/*.js, which the SPA rewrite answered with index.html.
// GitHub Pages (project page) still builds with relative paths.
export default defineConfig({
  base: process.env.VITE_BASE || (process.env.GITHUB_ACTIONS ? './' : '/'),
  plugins: [vue(), pagePreloads()],
  build: {
    // Catalog files stay files (never inlined), so they are cached on their own.
    assetsInlineLimit: (file) => (file.replaceAll('\\', '/').includes('/src/generated/') ? false : undefined),
    rollupOptions: {
      output: {
        // Long-lived vendor chunks: they change rarely, so browsers keep them
        // cached between deploys. Firestore gets its own chunk and is loaded only
        // by the pages that read it (src/firebaseDb.js).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](@firebase[\\/](firestore|webchannel-wrapper)|firebase[\\/]firestore)[\\/]/.test(id)) return 'firebase-firestore';
          if (/[\\/]node_modules[\\/](@firebase|firebase|idb)[\\/]/.test(id)) return 'firebase-core';
          if (/[\\/]node_modules[\\/](@vue|vue|vue-router)[\\/]/.test(id)) return 'vue';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api/gemini': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
      '/api/openai': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});