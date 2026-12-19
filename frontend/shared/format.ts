import type { UiLanguage } from '@shared/settings';

/** «5 минут назад», «вчера», «3 дня назад» — на языке интерфейса. */
export function relativeTime(iso: string, language: UiLanguage, now = Date.now()): string {
  const diff = (new Date(iso).getTime() - now) / 1000;
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 7],
    ['week', 4.35],
    ['month', 12],
    ['year', Number.POSITIVE_INFINITY],
  ];
  let value = diff;
  for (const [unit, size] of steps) {
    if (Math.abs(value) < size) {
      if (unit === 'second') return format.format(0, 'second');
      return format.format(Math.round(value), unit);
    }
    value /= size;
  }
  return '';
}

export function formatDateTime(iso: string, language: UiLanguage): string {
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

export function formatBytes(bytes: number, language: UiLanguage): string {
  const units = language === 'ru' ? ['Б', 'КБ', 'МБ', 'ГБ'] : ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
}

/** Длительность: «2 ч 10 мин», «15 мин», «< 1 мин». */
export function formatDuration(seconds: number, language: UiLanguage): string {
  const [h, m] = language === 'ru' ? ['ч', 'мин'] : ['h', 'min'];
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return `< 1 ${m}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} ${m}`;
  return rest === 0 ? `${hours} ${h}` : `${hours} ${h} ${rest} ${m}`;
}

/** Склонение для русского: plural(5, ['проект', 'проекта', 'проектов']). */
export function pluralRu(count: number, forms: readonly [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}
