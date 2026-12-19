import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDir } from '../../../tests/helpers/temp';
import { createJournal } from './journal';

let temp: Awaited<ReturnType<typeof createTempDir>>;
beforeEach(async () => {
  temp = await createTempDir();
});
afterEach(() => temp.cleanup());

const record = (k: string, t: string | null, h = 'h') => ({ k, h, s: 'Text', t, o: 'ai' as const });

describe('журнал переводов сборки', () => {
  it('дописывает пачками, последняя запись по ключу побеждает', async () => {
    const file = join(temp.dir, 'sub', 'journal.jsonl');
    const journal = createJournal(file, () => 7);
    expect((await journal.load()).size).toBe(0);
    await journal.append([record('a', 'Один'), record('b', null)]);
    await journal.append([record('a', 'Один, правка')]);
    expect((await journal.load()).get('a')).toEqual({ ...record('a', 'Один, правка'), ts: 7 });

    const reopened = createJournal(file);
    const loaded = await reopened.load();
    expect(loaded.get('a')?.t).toBe('Один, правка');
    expect(loaded.get('b')?.t).toBeNull();
    expect((await readFile(file, 'utf8')).trim().split('\n')).toHaveLength(3);
  });

  it('оборванная последняя строка и чужие строки пропускаются', async () => {
    const file = join(temp.dir, 'journal.jsonl');
    await writeFile(file, `${JSON.stringify({ ...record('a', 'Да'), ts: 1 })}\n{"k":"b","h":"x`);
    await appendFile(file, '\n{"other":true}\n');
    const loaded = await createJournal(file).load();
    expect([...loaded.keys()]).toEqual(['a']);
  });

  it('много повторов — файл переписывается без них', async () => {
    const file = join(temp.dir, 'journal.jsonl');
    const lines = Array.from({ length: 1_200 }, (_, index) =>
      JSON.stringify({ ...record(`k${index % 10}`, `v${index}`), ts: index }),
    );
    await writeFile(file, `${lines.join('\n')}\n`);
    const loaded = await createJournal(file).load();
    expect(loaded.size).toBe(10);
    expect(loaded.get('k9')?.t).toBe('v1199');
    expect((await readFile(file, 'utf8')).trim().split('\n')).toHaveLength(10);
  });
});
