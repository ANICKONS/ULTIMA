// Решения по сверке (шаг 4, третья часть): что человек решил о строке. Пишутся в журнал, как и
// переводы: последнее слово за последней записью, а идущий авто-перевод решения человека не
// перезаписывает (modpack-job.ts).
import type { ModpackDecision } from '@shared/modpacks';
import type { MarkupGrammar } from '../../translation/types';
import type { JournalInput } from './journal';
import { nativeWithMarkup } from './progress';
import type { Workspace } from './rows';

/**
 * Записи журнала для решения по строкам. Строки, к которым решение не относится, пропускаются:
 * - `keep-native` — есть перевод мода, и он ещё не действует (устарел, с замечаниями, его
 *   перекрыл наш перевод); замечание только о разметке — с разметкой нынешнего английского,
 *   если её можно перенести;
 * - `retranslate` — у строки есть действующий перевод (наш или мода);
 * - `review` — действует машинный перевод.
 */
export function decisionRecords(
  workspace: Workspace,
  decision: ModpackDecision,
  indices: readonly number[],
  grammar: MarkupGrammar | null = null,
): JournalInput[] {
  const out: JournalInput[] = [];
  for (const index of indices) {
    const unit = workspace.scan.units[index];
    const state = workspace.analysis.states[index];
    if (unit === undefined || state === undefined) continue;
    const record = workspace.records.get(unit.key);
    const current = record !== undefined && record.h === unit.hash ? record : undefined;
    const base = { k: unit.key, h: unit.hash, s: unit.text };
    if (decision === 'keep-native') {
      if (unit.native === null || state === 'native' || current?.o === 'native') continue;
      const fixed = nativeWithMarkup(grammar, unit, workspace.nativeIssues[index] ?? []);
      out.push({ ...base, t: fixed ?? unit.native.text, o: 'native' });
    } else if (decision === 'retranslate') {
      if (state !== 'translated' && state !== 'native') continue;
      out.push({ ...base, t: null, o: 'manual' });
    } else {
      if (state !== 'translated' || current?.o !== 'ai' || current.t === null) continue;
      out.push({
        ...base,
        t: current.t,
        o: 'reviewed',
        ...(current.e === undefined ? {} : { e: current.e }),
      });
    }
  }
  return out;
}
