import type { App, Session, WebContents } from 'electron';
import type { Logger } from '../core/logger';
import { isAllowedNavigation, originOf } from './navigation';

export interface SecurityOptions {
  /** Единственное происхождение, куда разрешена навигация. */
  appOrigin: string;
  log: Logger;
}

interface NavigationDetails {
  url: string;
  preventDefault(): void;
}

/**
 * Запреты для любого webContents: уход со страницы приложения, новые окна, `<webview>`.
 * Внешние ссылки открываются только через backend (`app:openExternal`, этап 1).
 */
export function hardenWebContents(contents: WebContents, options: SecurityOptions): void {
  const guard =
    (kind: string) =>
    (details: NavigationDetails): void => {
      if (isAllowedNavigation(details.url, options.appOrigin)) return;
      details.preventDefault();
      options.log.warn(`Blocked ${kind}`, originOf(details.url) ?? details.url);
    };

  contents.on('will-navigate', guard('navigation'));
  contents.on('will-frame-navigate', guard('frame navigation'));
  contents.on('will-redirect', guard('redirect'));

  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    options.log.warn('Blocked <webview>');
  });

  contents.setWindowOpenHandler(({ url }) => {
    options.log.warn('Blocked window.open', originOf(url) ?? url);
    return { action: 'deny' };
  });
}

/** Защищает все webContents, которые создаст приложение, включая будущие. */
export function installWebContentsSecurity(app: App, options: SecurityOptions): void {
  app.on('web-contents-created', (_event, contents) => {
    hardenWebContents(contents, options);
  });
}

export interface SessionSecurityOptions {
  log: Logger;
  /** CSP для ответов dev-сервера; в сборке CSP ставит обработчик `app://`. */
  devServer: { origin: string; contentSecurityPolicy: string } | null;
}

/** Запрещает все разрешения (камера, уведомления, геолокация…) и ставит CSP в режиме разработки. */
export function hardenSession(session: Session, options: SessionSecurityOptions): void {
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    options.log.warn('Denied permission request', permission);
    callback(false);
  });
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);

  const devServer = options.devServer;
  if (devServer === null) return;
  session.webRequest.onHeadersReceived((details, callback) => {
    if (originOf(details.url) !== devServer.origin) {
      callback({});
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [devServer.contentSecurityPolicy],
      },
    });
  });
}
