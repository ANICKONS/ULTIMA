/**
 * Происхождение адреса в виде `схема://хост[:порт]`.
 *
 * `URL.origin` для нестандартных схем (наша `app://`) в Node возвращает `"null"`,
 * поэтому происхождение собирается вручную.
 */
export function originOf(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  if (parsed.host === '') return null;
  return `${parsed.protocol}//${parsed.host}`;
}

/** Окно может переходить только в пределах своего происхождения (dev-сервер или `app://ultima`). */
export function isAllowedNavigation(targetUrl: string, appOrigin: string): boolean {
  const origin = originOf(targetUrl);
  return origin !== null && origin === appOrigin;
}
