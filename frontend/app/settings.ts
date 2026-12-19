// Настройки во frontend: копия backend-настроек, обновляется патчем. Изменение видно
// сразу (оптимистично), ответ backend — окончательная версия; ошибка откатывает изменение.
import type { Settings, SettingsPatch } from '@shared/settings';
import { call, subscribe } from '../platform/ipc';
import { createStore, useStore } from '../shared/store';

export const settingsStore = createStore<Settings | null>(null);

export async function loadSettings(): Promise<Settings> {
  const settings = await call('settings:get', {});
  settingsStore.set(settings);
  subscribe('settings:changed', (value) => settingsStore.set(value));
  return settings;
}

export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const before = settingsStore.get();
  if (before !== null) settingsStore.set(applyPatch(before, patch));
  try {
    const next = await call('settings:update', {
      patch: patch as Record<string, Record<string, unknown>>,
    });
    settingsStore.set(next);
    return next;
  } catch (error) {
    settingsStore.set(before);
    throw error;
  }
}

function applyPatch(settings: Settings, patch: SettingsPatch): Settings {
  const next = structuredClone(settings) as unknown as Record<string, Record<string, unknown>>;
  for (const [section, values] of Object.entries(
    patch as Record<string, Record<string, unknown>>,
  )) {
    const target = next[section];
    if (target === undefined) continue;
    for (const [key, value] of Object.entries(values)) {
      const inner = target[key];
      target[key] =
        typeof value === 'object' && value !== null && typeof inner === 'object' && inner !== null
          ? { ...inner, ...value }
          : value;
    }
  }
  return next as unknown as Settings;
}

/** Настройки уже загружены: компоненты внутри App вызывают это без проверки на null. */
export function useSettings(): Settings {
  const settings = useStore(settingsStore);
  if (settings === null) throw new Error('Settings are not loaded yet');
  return settings;
}
