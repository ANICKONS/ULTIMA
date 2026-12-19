import { isAbsolute, relative, resolve, sep } from 'node:path';
import { APP_HOST, APP_SCHEME } from '@shared/app';

/**
 * Путь к файлу собранного frontend для запроса `app://ultima/<путь>`.
 *
 * Возвращает `null`, если хост чужой, путь некорректен или выходит за пределы
 * папки frontend (`..`, закодированные `%2e%2e`, `%5c`, нулевой байт).
 */
export function resolveRendererFile(rendererDir: string, requestUrl: string): string | null {
  if (!URL.canParse(requestUrl)) return null;
  const url = new URL(requestUrl);
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;

  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const root = resolve(rendererDir);
  const file = resolve(root, relativePath);
  const fromRoot = relative(root, file);

  if (
    fromRoot === '' ||
    fromRoot.startsWith(`..${sep}`) ||
    fromRoot === '..' ||
    isAbsolute(fromRoot)
  ) {
    return null;
  }
  return file;
}
