import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const root = import.meta.dirname;
const fromRoot = (...segments: string[]): string => resolve(root, ...segments);

const alias = {
  '@shared': fromRoot('shared'),
  '@backend': fromRoot('backend'),
  '@frontend': fromRoot('frontend'),
};

export default defineConfig({
  // Main-процесс: пакеты из `dependencies` остаются внешними, остальное собирается в один бандл.
  main: {
    resolve: { alias },
    build: {
      rolldownOptions: {
        input: { index: fromRoot('backend/main.ts') },
      },
    },
  },
  // Preload работает в sandbox: require для node_modules там нет, поэтому один CommonJS-файл.
  preload: {
    resolve: { alias },
    build: {
      externalizeDeps: false,
      rolldownOptions: {
        input: { index: fromRoot('backend/preload/index.ts') },
      },
    },
  },
  renderer: {
    root: fromRoot('frontend'),
    resolve: { alias },
    // Заглушка платформы (frontend/platform/mock) в сборку Electron не попадает.
    define: { __ULTIMA_WEB__: 'false' },
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      strictPort: true,
      port: 5273,
    },
    build: {
      outDir: fromRoot('out/renderer'),
      emptyOutDir: true,
      minify: true,
      rolldownOptions: {
        input: { index: fromRoot('frontend/index.html') },
      },
    },
  },
});
