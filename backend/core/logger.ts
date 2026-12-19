import { join } from 'node:path';
import log from 'electron-log/main';
import type { Logger } from './log-types';
import { rotateLogFile } from './log-rotation';
import { redactValue } from './redact';

export type { Logger } from './log-types';

export interface LoggingOptions {
  /** Папка логов: `<userData>/logs`. */
  logsDir: string;
  /** Подробный лог и вывод в консоль (разработка). */
  verbose: boolean;
}

const LOG_FILE_NAME = 'main.log';
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ARCHIVED_FILES = 4;

/** Запись в `<userData>/logs/main.log` с ротацией 5 × 5 МБ и маскированием секретов. */
export function initLogging(options: LoggingOptions): void {
  const file = log.transports.file;
  file.resolvePathFn = () => join(options.logsDir, LOG_FILE_NAME);
  file.maxSize = MAX_FILE_BYTES;
  file.archiveLogFn = (oldFile) => {
    rotateLogFile(oldFile.path, ARCHIVED_FILES);
  };
  file.sync = false;
  file.level = options.verbose ? 'debug' : 'info';
  file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}]{scope} {text}';
  log.transports.console.level = options.verbose ? 'debug' : false;
  log.hooks.push((message) => ({
    ...message,
    data: message.data.map((item) => redactValue(item)),
  }));
}

export function getLogger(scope: string): Logger {
  return log.scope(scope);
}
