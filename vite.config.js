import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite build --mode demo` makes the static live demo: sample data, no server, relative paths for GitHub Pages.
export default defineConfig(({ mode }) => ({
  root: 'client',
  base: mode === 'demo' ? './' : '/',
  plugins: [react()],
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify(mode === 'demo') },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/auth': 'http://127.0.0.1:3001',
    },
  },
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist', emptyOutDir: true },
}));
