/** Склейка классов: ложные значения пропускаются. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/** Размеры иконок lucide: обычная и крупная. */
export const ICON = { size: 16, strokeWidth: 1.75 } as const;
export const ICON_SM = { size: 14, strokeWidth: 1.9 } as const;
/** Для плашек сведений (MetaChip). */
export const ICON_XS = { size: 12, strokeWidth: 2 } as const;
export const ICON_LG = { size: 20, strokeWidth: 1.6 } as const;

export type Tone =
  'neutral' | 'success' | 'info' | 'warning' | 'danger' | 'ai' | 'game' | 'discord' | 'boosty';

export const toneClass = (tone: Tone): string => `tone-${tone}`;
