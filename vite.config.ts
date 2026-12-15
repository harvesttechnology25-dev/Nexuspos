import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './', // Ensures assets load correctly in XAMPP subfolders
  optimizeDeps: {
    // Pre-bundle heavy libraries used inside lazy-loaded modules upfront so Vite dev server
    // never triggers mid-session 504 Outdated Optimize Dep module loading errors.
    include: [
      'react',
      'react-dom',
      'lucide-react',
      'recharts',
      'jspdf',
      'jspdf-autotable',
      'xlsx',
      'html5-qrcode',
      'jsbarcode',
      'motion/react'
    ]
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/node_modules/recharts/') || id.includes('/node_modules/d3-')) {
              return 'vendor-charts';
            }
            if (
              id.includes('/node_modules/jspdf/') ||
              id.includes('/node_modules/jspdf-autotable/') ||
              id.includes('/node_modules/xlsx/') ||
              id.includes('/node_modules/html2canvas/')
            ) {
              return 'vendor-export';
            }
            if (id.includes('/node_modules/html5-qrcode/') || id.includes('/node_modules/jsbarcode/')) {
              return 'vendor-barcode';
            }
            if (id.includes('/node_modules/motion/') || id.includes('/node_modules/framer-motion/')) {
              return 'vendor-motion';
            }
          }
        }
      }
    }
  }
});
