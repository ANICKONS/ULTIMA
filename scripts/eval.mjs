// Эталонный набор: `npm run eval [-- движки…]`. Запускает собранное приложение без окна
// (backend/eval/eval-mode.ts) и печатает отчёт. Движки: `google`, `ollama:<модель>`,
// `cloud:<сервис>[:<модель>]`; без них — все доступные. `ULTIMA_EVAL_LIMIT=20` — быстрая проба.
// Electron в консоль не пишет, поэтому отчёт читается из файла после выхода.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const electron = require('electron');
const userData = process.env.ULTIMA_USER_DATA || join(process.env.APPDATA ?? '', 'ULTIMA-dev');
const latest = join(userData, 'eval', 'latest.md');
const before = existsSync(latest) ? statSync(latest).mtimeMs : 0;

const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, ULTIMA_EVAL: process.argv.slice(2).join(' ') || '1' },
});
child.on('exit', (code) => {
  if (!existsSync(latest) || statSync(latest).mtimeMs === before) {
    console.error(
      `Отчёт не появился: смотрите ${join(userData, 'logs', 'main.log')} (eval: failed).`,
    );
    process.exit(code || 1);
  }
  console.log(readFileSync(latest, 'utf8'));
  console.log(`Отчёт и переводы: ${join(userData, 'eval')}`);
});
