import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(() => {
  return {
    base: './',
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    define: {
      'import.meta.env': JSON.stringify({
        MODE: 'production',
        PROD: true,
        DEV: false,
        BASE_URL: './',
      }),
    },
    build: {
      outDir: 'dist-gas',
      emptyOutDir: true,
      cssCodeSplit: false,
      assetsInlineLimit: 2000000,
      chunkSizeWarningLimit: 10000,
      minify: 'esbuild',
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
          format: 'iife',
          entryFileNames: 'assets/app.js',
          assetFileNames: 'assets/[name][extname]',
        },
      },
    },
  };
});
