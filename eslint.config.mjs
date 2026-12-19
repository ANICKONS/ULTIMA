// ESLint: TypeScript, хуки React и границы слоёв. Границы — это главное правило проекта:
// frontend не знает про Electron и Node, ядро backend не знает про игры, общий код
// (`shared/`) не знает ни про одну из сторон.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const restrict = (...patterns) => ['error', { patterns }];

export default tseslint.config(
  {
    ignores: ['out/**', 'release/**', 'node_modules/**', 'tools/**', 'docs/**', 'resources/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': 'error',
    },
  },
  // ── backend и shared: Node ────────────────────────────────────────────────
  {
    files: ['backend/**/*.ts', 'shared/**/*.ts', 'tests/**/*.ts', '*.mts', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['scripts/**/*.mjs'],
    rules: { 'no-console': 'off' },
  },
  // ── setup/ui: страница окна установки (WebView2), обычные скрипты без сборки ──
  {
    files: ['setup/ui/**/*.js'],
    languageOptions: { globals: globals.browser, sourceType: 'script' },
  },
  {
    files: ['shared/**/*.ts'],
    rules: {
      'no-restricted-imports': restrict(
        {
          group: ['@backend/*', '@frontend/*', '../backend/*', '../frontend/*'],
          message: 'shared/ не зависит от backend и frontend.',
        },
        {
          group: ['electron', 'node:*'],
          message: 'shared/ работает в обоих процессах: без Electron и Node.',
        },
      ),
    },
  },
  {
    files: ['backend/**/*.ts'],
    rules: {
      'no-restricted-imports': restrict({
        group: ['@frontend/*'],
        message: 'backend не импортирует frontend.',
      }),
    },
  },
  {
    files: ['backend/core/**/*.ts'],
    rules: {
      'no-restricted-imports': restrict(
        { group: ['@frontend/*'], message: 'backend не импортирует frontend.' },
        {
          group: [
            '../games/*',
            '../services/*',
            '../ipc/*',
            '@backend/games/*',
            '@backend/services/*',
          ],
          message: 'core/ — инфраструктура: про игры и сервисы она не знает.',
        },
      ),
    },
  },
  {
    files: ['backend/services/**/*.ts'],
    rules: {
      'no-restricted-imports': restrict(
        { group: ['@frontend/*'], message: 'backend не импортирует frontend.' },
        {
          group: ['../../games/*/**', '@backend/games/*/**'],
          message: 'Сервисы работают с играми только через контракт (games/contract.ts).',
        },
      ),
    },
  },
  // ── frontend: браузер ─────────────────────────────────────────────────────
  {
    files: ['frontend/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        {
          allowConstantExport: true,
          allowExportNames: [
            'useLocale',
            'useT',
            'messagesFor',
            'requestIntegrationPanel',
            'closeIntegrationPanel',
          ],
        },
      ],
      'no-restricted-imports': restrict(
        {
          group: ['@backend/*', '../backend/*'],
          message: 'frontend говорит с backend только через platform/ipc.',
        },
        {
          group: ['electron', 'node:*'],
          message: 'frontend работает в sandbox: без Electron и Node.',
        },
      ),
    },
  },
  {
    files: ['frontend/design/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrict(
        { group: ['@backend/*', 'electron', 'node:*'], message: 'frontend работает в sandbox.' },
        {
          group: [
            '@frontend/app/*',
            '@frontend/features/*',
            '@frontend/games/*',
            '@frontend/platform/*',
          ],
          message: 'design/ — нижний слой: только примитивы, без фич и платформы.',
        },
      ),
    },
  },
  prettier,
);
