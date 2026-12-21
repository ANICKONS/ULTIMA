// Ревизии сборки: при каждом скане (кроме первого) — что изменилось с прошлого. Моды — по
// отпечатку паков, строки — по contentuid и хэшу английского текста. Хранятся последние
// `MODPACK_REVISIONS_KEPT` в `revisions\<время скана>.json`; скан без изменений ревизию не пишет.
import { z } from 'zod';
import type {
  ModpackChangeKind,
  ModpackChangePage,
  ModpackRevision,
  ModpackScope,
} from '@shared/modpacks';
import { ModpackChangeKindSchema } from '@shared/modpacks';
import type { ScanFile } from './modpack-store';
import { inScope, modOf, orderOf, type Workspace } from './rows';

export const REVISION_FILE_VERSION = 1;

export const RevisionFileSchema = z.strictObject({
  version: z.literal(REVISION_FILE_VERSION),
  id: z.iso.datetime(),
  previous: z.iso.datetime(),
  mods: z.strictObject({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    updated: z.array(z.string()),
  }),
  /** Изменения строк: вид, contentuid, мод, категория мода, английский до и после. */
  changes: z.array(
    z.tuple([
      ModpackChangeKindSchema,
      z.string(),
      z.string(),
      z.string().nullable(),
      z.string().nullable(),
      z.string().nullable(),
    ]),
  ),
});
export type RevisionFile = z.infer<typeof RevisionFileSchema>;

/** Имя файла ревизии по времени скана: без двоеточий и точек. */
export const revisionFileName = (id: string): string => `${id.replace(/[:.]/g, '-')}.json`;

function modsDiff(previous: ScanFile, next: ScanFile): RevisionFile['mods'] {
  const before = new Map(previous.mods.map((mod) => [mod.name, mod.fingerprint]));
  const after = new Map(next.mods.map((mod) => [mod.name, mod.fingerprint]));
  const added: string[] = [];
  const updated: string[] = [];
  for (const [name, fingerprint] of after) {
    const old = before.get(name);
    if (old === undefined) added.push(name);
    // Скан до ревизий отпечатков не хранил: такой мод обновлённым не считается.
    else if (old !== '' && fingerprint !== '' && old !== fingerprint) updated.push(name);
  }
  const removed = [...before.keys()].filter((name) => !after.has(name));
  return { added, removed, updated };
}

/** Ревизия между сканами; ничего не изменилось — `null`. */
export function diffScans(previous: ScanFile, next: ScanFile): RevisionFile | null {
  const mods = modsDiff(previous, next);
  const modName = (scan: ScanFile, index: number) => scan.mods[index]?.name ?? '';
  const category = (scan: ScanFile, index: number) => scan.mods[index]?.category ?? null;
  const before = new Map(previous.units.map((unit) => [unit.key, unit]));
  const changes: RevisionFile['changes'] = [];
  for (const index of orderOf(next.units)) {
    const unit = next.units[index];
    if (unit === undefined) continue;
    const old = before.get(unit.key);
    before.delete(unit.key);
    if (old !== undefined && old.hash === unit.hash) continue;
    const mod = modOf(unit);
    changes.push([
      old === undefined ? 'added' : 'changed',
      unit.key,
      modName(next, mod),
      category(next, mod),
      old?.text ?? null,
      unit.text,
    ]);
  }
  for (const unit of before.values()) {
    const mod = modOf(unit);
    changes.push([
      'removed',
      unit.key,
      modName(previous, mod),
      category(previous, mod),
      unit.text,
      null,
    ]);
  }
  const nothing =
    changes.length === 0 && mods.added.length + mods.removed.length + mods.updated.length === 0;
  if (nothing) return null;
  return {
    version: REVISION_FILE_VERSION,
    id: next.scannedAt,
    previous: previous.scannedAt,
    mods,
    changes,
  };
}

export function summaryOfRevision(file: RevisionFile): ModpackRevision {
  const strings = { added: 0, changed: 0, removed: 0 };
  for (const [kind] of file.changes) strings[kind] += 1;
  return { id: file.id, previous: file.previous, mods: file.mods, strings };
}

/** Изменения ревизии страницей: область (по имени и категории мода), вид, поиск. */
export function changesPage(
  file: RevisionFile,
  workspace: Workspace,
  input: {
    scope: ModpackScope;
    kind: ModpackChangeKind | 'all';
    query: string;
    offset: number;
    limit: number;
  },
): ModpackChangePage {
  const { scan, analysis } = workspace;
  workspace.indexByKey ??= new Map(scan.units.map((unit, index) => [unit.key, index]));
  const indexByKey = workspace.indexByKey;
  const scopeMod = input.scope.kind === 'mod' ? (scan.mods[input.scope.mod]?.name ?? null) : null;
  const query = input.query.trim().toLowerCase();
  const counts = { all: 0, added: 0, changed: 0, removed: 0 };
  const picked: RevisionFile['changes'] = [];
  for (const change of file.changes) {
    const [kind, key, mod, category, before, after] = change;
    if (input.scope.kind === 'mod' && mod !== scopeMod) continue;
    if (input.scope.kind === 'category' && category !== input.scope.name) continue;
    // Меню модов: строка меню в нынешнем скане (удалённой строки в нём нет).
    if (input.scope.kind === 'menu') {
      const at = indexByKey.get(key);
      const unit = at === undefined ? undefined : scan.units[at];
      if (unit === undefined || !inScope(scan, unit, input.scope)) continue;
    }
    if (
      query !== '' &&
      key.toLowerCase() !== query &&
      !(before?.toLowerCase().includes(query) ?? false) &&
      !(after?.toLowerCase().includes(query) ?? false)
    ) {
      continue;
    }
    counts.all += 1;
    counts[kind] += 1;
    if (input.kind === 'all' || input.kind === kind) picked.push(change);
  }
  return {
    total: picked.length,
    counts,
    rows: picked
      .slice(input.offset, input.offset + input.limit)
      .map(([kind, key, mod, , before, after]) => {
        const index = indexByKey.get(key);
        return {
          kind,
          key,
          mod,
          before,
          after,
          state:
            kind === 'removed' || index === undefined ? null : (analysis.states[index] ?? null),
        };
      }),
  };
}
