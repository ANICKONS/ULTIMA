// Скан сборки BG3: все паки профиля (по 4 одновременно, с кэшем), тексты игры, строки.
import { join } from 'node:path';
import { throwIfAborted } from '../../../core/errors';
import { mapLimit } from '../../../core/map-limit';
import type { ModpackScan, ModpackScanInput, PipelineContext } from '../../contract';
import { createDivine } from '../divine';
import { larianFolder } from '../languages';
import { DIVINE } from '../tools';
import { collectModpack, type ScannedPak } from './collect';
import { PAK_CACHE_DIR, scanPakCached } from './pak-scan';
import { loadVanilla } from './vanilla';

/** Процессов Divine одновременно: больше упирается в диск. */
const CONCURRENCY = 4;

export async function scanBg3Modpack(
  input: ModpackScanInput,
  context: PipelineContext,
): Promise<ModpackScan> {
  const divine = createDivine(await context.resolveTool(DIVINE.id));
  const folder = larianFolder(input.language);
  const jobs = input.profile.mods.flatMap((mod) =>
    mod.paks.map((pak) => ({
      pak,
      mod: mod.name,
      nameFromMeta: mod.nameFromMeta === true,
      category: mod.category,
      priority: mod.priority,
    })),
  );
  const dirs = { cacheDir: join(input.cacheDir, PAK_CACHE_DIR), tempDir: context.tempDir };
  let done = 0;
  context.progress('paks', 0, jobs.length);
  const paks = await mapLimit(jobs, CONCURRENCY, async (job): Promise<ScannedPak> => {
    throwIfAborted(context.signal);
    const { scan } = await scanPakCached(divine, job.pak, dirs, context.signal);
    done += 1;
    context.progress('paks', done, jobs.length);
    const name = job.nameFromMeta ? scan.meta?.name.trim() || job.mod : job.mod;
    return { scan, mod: name, category: job.category, priority: job.priority };
  });

  context.progress('vanilla', 0, 1);
  const vanilla = await loadVanilla(
    divine,
    { gamePath: input.gamePath, folder, cacheDir: input.cacheDir, tempDir: context.tempDir },
    context.signal,
  );
  throwIfAborted(context.signal);
  context.progress('collect', 0, 1);
  return collectModpack({
    paks,
    loadOrder: input.profile.loadOrder,
    vanilla,
    targetFolder: folder,
    own: input.own,
  });
}
