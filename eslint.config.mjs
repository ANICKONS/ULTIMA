import { statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import js from '@eslint/js'
import globals from 'globals'
import boundaries from 'eslint-plugin-boundaries'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

const CONFIG_FILE = fileURLToPath(import.meta.url)
const FRONTEND_DIR = path.join(path.dirname(CONFIG_FILE), 'Frontend')

/**
 * Import layers of the renderer (foundation §4). A layer may import itself and the layers listed
 * for it; nothing imports upwards. `assets` holds static files and is importable from anywhere.
 */
const LAYER_DEPENDENCIES = {
  design: [],
  shared: ['design'],
  platform: ['shared', 'design'],
  locales: ['shared', 'design'],
  features: ['platform', 'locales', 'shared', 'design'],
  games: ['features', 'platform', 'locales', 'shared', 'design'],
  app: ['games', 'features', 'platform', 'locales', 'shared', 'design'],
}
const ALIASES = [...Object.keys(LAYER_DEPENDENCIES), 'assets']
const RESOLVE_SUFFIXES = ['', '.js', '.jsx', '/index.js', '/index.jsx']

const isFile = (candidate) => statSync(candidate, { throwIfNoEntry: false })?.isFile() ?? false

// eslint-plugin-boundaries resolves imports through `import/resolver`, and no alias resolver
// package is installed. This module therefore also exports a minimal resolver (interface v2)
// for the `@layer/...` aliases; it is referenced below by this file's own path.
export const interfaceVersion = 2

/** @param {string} source */
export function resolve(source) {
  const match = /^@([a-z]+)(?:\/(.+))?$/.exec(source)
  if (!match || !ALIASES.includes(match[1])) return { found: false }
  const base = path.join(FRONTEND_DIR, match[1], match[2] ?? '')
  const resolved = RESOLVE_SUFFIXES.map((suffix) => base + suffix).find(isFile)
  return resolved ? { found: true, path: resolved } : { found: false }
}

const unusedVars = ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^[A-Z_]' }]

export default [
  { ignores: ['dist/**', 'dist-electron/**', 'release/**', 'node_modules/**', 'tools/**', '_legacy_assets/**', 'build/**'] },
  js.configs.recommended,
  {
    files: ['Frontend/**/*.{js,jsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      boundaries,
    },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, __APP_VERSION__: 'readonly' },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: {
      'import/resolver': {
        [CONFIG_FILE]: {},
        node: { extensions: ['.js', '.jsx'] },
      },
      'boundaries/elements': ALIASES.map((type) => ({ type, pattern: `Frontend/${type}` })),
    },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-unused-vars': unusedVars,
      'boundaries/dependencies': ['error', {
        default: 'disallow',
        policies: Object.entries(LAYER_DEPENDENCIES).map(([type, allowed]) => ({
          from: { element: { type } },
          allow: { to: { element: { type: [type, ...allowed, 'assets'] } } },
        })),
      }],
    },
  },
  {
    files: ['Backend/**/*.js', 'scripts/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': unusedVars,
    },
  },
  {
    files: ['*.config.js', '*.config.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
]
