import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({mode}) => {
  if (mode === 'gas') {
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
  }

  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          navigateFallback: null,
          navigateFallbackDenylist: [/^\/api/, /^\/src\//, /^\/@/, /^\/node_modules\//],
        },
        manifest: {
          name: 'Remix SISTA TAMBORA',
          short_name: 'SISTA TAMBORA',
          description: 'Enterprise Resource Planning (ERP) terintegrasi Sekolah Rombel KTCT Tambora.',
          theme_color: '#4f46e5',
          background_color: '#ffffff',
          display: 'standalone',
          icons: [
            {
              src: '/logo-rombel.png',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: '/logo-rombel.png',
              sizes: '512x512',
              type: 'image/png'
            }
          ]
        }
      })
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'motion/react',
        'recharts',
        'lucide-react',
        'zustand',
        'clsx',
        'tailwind-merge',
        'sweetalert2',
        'xlsx',
        'jspdf',
        'jspdf-autotable',
        'html2canvas-pro',
        'html5-qrcode',
        'pdfjs-dist',
        'canvas-confetti'
      ],
    },
    build: {
      chunkSizeWarningLimit: 2500,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/');
            if (normalizedId.includes('/src/data/autoSyncEngine')) {
              return 'auto-sync-engine';
            }
            if (!normalizedId.includes('node_modules')) return;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/@supabase/')) {
              return 'vendor-supabase';
            }
            if (id.includes('/@google/genai/')) {
              return 'vendor-genai';
            }
            if (id.includes('/recharts/') || id.includes('/d3/') || id.includes('/d3-') || id.includes('/victory-vendor/')) {
              return 'vendor-charts';
            }
            if (id.includes('/xlsx/')) {
              return 'vendor-xlsx';
            }
            if (id.includes('/jspdf') || id.includes('/html2canvas')) {
              return 'vendor-pdf-export';
            }
            if (id.includes('/pdfjs-dist/')) {
              return 'vendor-pdfjs';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/motion/') || id.includes('/framer-motion/')) {
              return 'vendor-motion';
            }
            if (id.includes('/html5-qrcode/') || id.includes('/qrcode') || id.includes('/react-qr-code/')) {
              return 'vendor-qr';
            }
            if (id.includes('/sweetalert2/')) {
              return 'vendor-swal';
            }
            if (id.includes('/zustand/')) {
              return 'vendor-state';
            }
          }
        }
      }
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: false,
    },
  };
});
