import { describe, expect, it } from 'vitest';
import { en } from '../../locales/en';
import { ru } from '../../locales/ru';
import { BEACONS, compareVersions, visibleBeacons, type BeaconDefinition } from './beacons';

// Маячков в выпуске пока нет: проверяем на своих (id в типе — из локали, здесь он не важен).
const beacon = (id: string, since: string) =>
  ({ id, anchor: 'help', since }) as unknown as BeaconDefinition;

describe('маячки новых функций', () => {
  it('версии сравниваются по числам, хвост -beta не учитывается', () => {
    expect(compareVersions('2.0.10', '2.0.9')).toBe(1);
    expect(compareVersions('2.0.0', '2.0.0-beta.3')).toBe(0);
    expect(compareVersions('2.0', '2.0.1')).toBe(-1);
    expect(compareVersions('10.0.0', '9.9.9')).toBe(1);
  });

  it('у каждого маячка выпуска есть текст в обеих локалях', () => {
    for (const item of BEACONS) {
      expect(ru.lessons.beacons[item.id]?.title, item.id).toBeTruthy();
      expect(en.lessons.beacons[item.id]?.text, item.id).toBeTruthy();
    }
  });

  it('видит тот, кто обновился с версии старше функции, и только пока не посмотрел', () => {
    const list = [beacon('a', '2.0.1'), beacon('b', '2.0.2'), beacon('c', '2.1.0')];
    const ids = (previous: string | null, seen: Record<string, boolean> = {}) =>
      visibleBeacons(list, previous, '2.0.2', seen).map((item) => item.id);
    // Первый запуск — маячков нет: новичку — уроки.
    expect(ids(null)).toEqual([]);
    expect(ids('2.0.0')).toEqual(['a', 'b']);
    expect(ids('2.0.1')).toEqual(['b']);
    expect(ids('2.0.2')).toEqual([]);
    expect(ids('2.0.0', { a: true })).toEqual(['b']);
  });
});
