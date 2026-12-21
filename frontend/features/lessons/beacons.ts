// Маячки новых функций: точка у элемента, который появился или изменился в обновлении. Их
// видит только тот, кто обновился с версии старше `since`; новичку — уроки.
// Маячок гаснет, когда его посмотрели или нажали сам элемент.
//
// Добавить маячок к выпуску: строка в BEACONS (якорь — как у уроков, `anchors.ts`) и текст в
// `lessons.beacons` обеих локалей, например:
//   { id: 'customService', anchor: 'cloud.service', since: '2.0.1' }
import { settingsStore, updateSettings } from '../../app/settings';
import { call } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';
import type { LessonAnchor } from './anchors';

/** Id маячка; текст — `lessons.beacons[id]` в обеих локалях (это проверяет тест). */
export type BeaconId = string;

export interface BeaconDefinition {
  id: BeaconId;
  anchor: LessonAnchor;
  /** Версия, в которой функция появилась. */
  since: string;
}

export const BEACONS: readonly BeaconDefinition[] = [
  // 2.1.0: меню настроек мода (MCM) отдельно от текстов, новый экран сборки.
  { id: 'menuParts', anchor: 'editor.parts', since: '2.1.0' },
  { id: 'modpackMenus', anchor: 'modpack.menus', since: '2.1.0' },
  { id: 'modpackChecks', anchor: 'modpack.view.checks', since: '2.1.0' },
];

/** Сравнение версий `2.0.10` > `2.0.9`; хвост вроде `-beta.1` не учитывается. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string) =>
    value
      .split('-')[0]
      ?.split('.')
      .map((part) => Number.parseInt(part, 10) || 0) ?? [];
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

/** Какие маячки показать: функция новее версии, с которой обновились, и её ещё не смотрели. */
export function visibleBeacons(
  list: readonly BeaconDefinition[],
  previous: string | null,
  current: string,
  seen: Readonly<Record<string, boolean>>,
): BeaconDefinition[] {
  if (previous === null) return [];
  return list.filter(
    (beacon) =>
      seen[beacon.id] !== true &&
      compareVersions(previous, beacon.since) < 0 &&
      compareVersions(beacon.since, current) <= 0,
  );
}

/** Версии этого запуска: с какой обновились (до записи новой) и какая сейчас. */
const versions = createStore<{ previous: string | null; current: string } | null>(null);

export function useVersions(): { previous: string | null; current: string } | null {
  return useStore(versions);
}

/**
 * Один раз при запуске: запомнить, с какой версии обновились, и записать нынешнюю. Ошибка —
 * маячков просто не будет.
 */
export async function loadVersions(): Promise<void> {
  if (versions.get() !== null) return;
  const settings = settingsStore.get();
  if (settings === null) return;
  const { version } = await call('app:info', {});
  versions.set({ previous: settings.onboarding.lastVersion, current: version });
  if (settings.onboarding.lastVersion !== version) {
    await updateSettings({ onboarding: { lastVersion: version } });
  }
}

export function markBeaconSeen(id: BeaconId): void {
  if (settingsStore.get()?.onboarding.beacons[id] === true) return;
  void updateSettings({ onboarding: { beacons: { [id]: true } } }).catch(() => undefined);
}
