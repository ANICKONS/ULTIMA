import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'

const fromRoot = (relative) => fileURLToPath(new URL(relative, import.meta.url))

// Read the version at config time so package.json never ends up in the renderer bundle.
const pkg = JSON.parse(readFileSync(fromRoot('./package.json'), 'utf8'))

// `--mode web` (npm run dev:web / build:web) or ULTIMA_WEB=1 runs the renderer alone
// in a browser on top of Frontend/platform/mock, without starting Electron.
const isWebOnly = (mode) => mode === 'web' || process.env.ULTIMA_WEB === '1'

const FRONTEND_ALIASES = ['app', 'design', 'platform', 'locales', 'features', 'games', 'shared', 'assets']

/**
 * React Refresh injects an inline preamble <script> in dev. The strict CSP in index.html
 * blocks inline scripts, so the dev server (and only the dev server) allows them.
 * @returns {import('vite').Plugin}
 */
function devInlineScriptCsp() {
  return {
    name: 'ultima:dev-csp',
    apply: 'serve',
    transformIndexHtml: (html) =>
      html.replace("default-src 'self';", "default-src 'self'; script-src 'self' 'unsafe-inline';"),
  }
}

function electronPlugins(webOnly) {
  if (webOnly) return []
  return electron([
    {
      entry: 'Backend/main.js',
      vite: {
        build: {
          chunkSizeWarningLimit: 4096,
          rolldownOptions: { external: ['electron', 'node-unrar-js'] },
        },
      },
      onstart({ startup }) {
        startup()
      },
    },
    {
      entry: 'Backend/preload.js',
      onstart(options) {
        options.reload()
      },
    },
  ])
}

export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: Object.fromEntries(
      FRONTEND_ALIASES.map((name) => [`@${name}`, fromRoot(`./Frontend/${name}`)]),
    ),
  },
  server: {
    host: '127.0.0.1',
    hmr: { host: '127.0.0.1' },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/') || id.includes('node_modules/scheduler')) {
            return 'vendor-react'
          }
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons'
        },
      },
    },
  },
  plugins: [react(), devInlineScriptCsp(), ...electronPlugins(isWebOnly(mode))],
}))
