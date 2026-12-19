/**
 * Content-Security-Policy окна.
 *
 * Сборка: скрипты, стили, шрифты и картинки только из `app://ultima`. Сети из
 * frontend нет — все запросы идут через backend. `style-src 'unsafe-inline'` нужен
 * для атрибутов `style` (CSS-переменные блика за курсором и т. п.), скриптов это не касается.
 *
 * Разработка: Vite вставляет inline-скрипт React Refresh и ходит на dev-сервер по WebSocket.
 */
export function buildContentSecurityPolicy(devServerOrigin: string | null): string {
  const isDev = devServerOrigin !== null;
  const devSocket = isDev ? devServerOrigin.replace(/^http/, 'ws') : '';

  const directives: Record<string, string[]> = {
    'default-src': ["'none'"],
    'script-src': isDev ? ["'self'", "'unsafe-inline'"] : ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': isDev ? ["'self'", devSocket] : ["'self'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-src': ["'none'"],
    'frame-ancestors': ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}
