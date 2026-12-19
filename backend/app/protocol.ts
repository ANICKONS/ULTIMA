import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import { APP_SCHEME } from '@shared/app';
import type { Logger } from '../core/logger';
import { resolveRendererFile } from './renderer-files';

/**
 * Регистрирует схему `app://` как стандартную и защищённую. Вызывается до `app.whenReady()`.
 * Стандартная схема даёт окну постоянное происхождение `app://ultima` для CSP и проверки отправителя IPC.
 */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    },
  ]);
}

export interface ServeRendererOptions {
  rendererDir: string;
  contentSecurityPolicy: string;
  log: Logger;
}

/** Отдаёт собранный frontend по `app://ultima/…` с заголовками безопасности. */
export function serveRenderer(options: ServeRendererOptions): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveRendererFile(options.rendererDir, request.url);
    if (file === null) {
      options.log.warn('Blocked renderer request', request.url);
      return new Response('Not found', { status: 404 });
    }

    const response = await net.fetch(pathToFileURL(file).toString());
    if (!response.ok) return new Response('Not found', { status: 404 });

    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', options.contentSecurityPolicy);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    return new Response(response.body, { status: response.status, headers });
  });
}
