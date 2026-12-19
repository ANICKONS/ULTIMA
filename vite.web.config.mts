// Frontend в обычном браузере, без Electron. Вместо моста preload работает заглушка
// `frontend/platform/mock`: так интерфейс можно разрабатывать и снимать скриншоты
// без запуска приложения.
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = import.meta.dirname;

export default defineConfig({
  root: resolve(root, 'frontend'),
  resolve: {
    alias: {
      '@shared': resolve(root, 'shared'),
      '@frontend': resolve(root, 'frontend'),
    },
  },
  define: {
    __ULTIMA_WEB__: 'true',
  },
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5199,
    strictPort: true,
  },
  build: {
    outDir: resolve(root, 'out/web'),
    emptyOutDir: true,
  },
});
