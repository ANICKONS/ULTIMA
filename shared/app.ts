/** Схема и хост, по которым собранный frontend грузится в окно: `app://ultima/`. */
export const APP_SCHEME = 'app';
export const APP_HOST = 'ultima';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;

/** Имя приложения и папки данных в %APPDATA%. Совпадает с 1.x — менять нельзя. */
export const APP_NAME = 'ULTIMA';
