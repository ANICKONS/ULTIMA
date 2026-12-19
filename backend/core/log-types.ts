/**
 * Логгер модуля. Тип отдельно от реализации: worker и тесты получают логгер
 * через параметры и не тянут electron-log, который работает только в main.
 */
export interface Logger {
  debug(...data: unknown[]): void;
  info(...data: unknown[]): void;
  warn(...data: unknown[]): void;
  error(...data: unknown[]): void;
}
