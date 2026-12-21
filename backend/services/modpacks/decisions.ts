// Решения по сверке (шаг 4, третья часть): что человек решил о строке. Пишутся в журнал, как и
// переводы: последнее слово за последней записью, а идущий авто-перевод решения человека не
// перезаписывает (modpack-job.ts).
import type { ModpackDecision } from '@shared/modpacks';
import type { MarkupGrammar } from '../../translation/types';
import { isCopy } from './analyzer';
import type { JournalInput } from './journal';
import { nativeWithMarkup } from './progress';
import { fixAt, type Workspace } from './rows';

/**
 * Записи журнала для решения по строкам. Строки, к которым решение не относится, пропускаются:
 * - `keep-native` — есть перевод мода, и он ещё не действует (устарел, с замечаниями, его
 *   перекрыл наш перевод); замечание только о разметке — с разметкой нынешнего английского,
 *   если её можно перенести;
 * - `retranslate` — у строки есть действующий перевод (наш или мода);
 * - `review` — действует машинный перевод (черновик ИИ);
 * - `unreview` — действует оставленный человеком машинный перевод: он снова черновик;
 * - `fix` — строку можно исправить без движка (fixes.ts).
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
      // Английский текст в файле перевода мода — не перевод: оставлять нечего.
      if (isCopy(workspace.nativeIssues[index] ?? [])) continue;
      const fixed = nativeWithMarkup(grammar, unit, workspace.nativeIssues[index] ?? []);
      out.push({ ...base, t: fixed ?? unit.native.text, o: 'native' });
    } else if (decision === 'retranslate') {
      if (state !== 'translated' && state !== 'native') continue;
      out.push({ ...base, t: null, o: 'manual' });
    } else if (decision === 'fix') {
      const fixed = fixAt(workspace, index);
      if (fixed !== null) out.push({ ...fixed.record, r: 'fix' });
    } else if (decision === 'unreview') {
      if (state !== 'translated' || current?.o !== 'reviewed' || current.t === null) continue;
      out.push({
        ...base,
        t: current.t,
        o: 'ai',
        ...(current.e === undefined ? {} : { e: current.e }),
        ...(current.r === undefined ? {} : { r: current.r }),
      });
    } else {
      if (state !== 'translated' || current?.o !== 'ai' || current.t === null) continue;
      out.push({
        ...base,
        t: current.t,
        o: 'reviewed',
        ...(current.e === undefined ? {} : { e: current.e }),
        // Оставленное исправление — по-прежнему исправление: его видно в «Исправленных».
        ...(current.r === undefined ? {} : { r: current.r }),
      });
    }
  }
  return out;
}
