// Действия ко всем строкам на экране — плавающей панелью внизу списка, по центру: не занимают
// места над таблицей, не смешиваются с фильтрами и видны при любой прокрутке. «Исправить
// автоматически» (на «Проверке» видно всегда: исправлять нечего — неактивно и говорит почему),
// «Исправить с ИИ» на «Проверке», у устаревших переводов модов и изменившихся строк (перевести
// заново с опорой на прежний перевод), у черновиков ИИ — «Перевести заново» и «Оставить все», у
// устаревших переводов модов — «Оставить переводы модов». В узком списке подписи короче.
import { CheckCheck, PackageCheck, RotateCcw, Sparkles, Wand2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModpackFilter, ModpackRows } from '@shared/modpacks';
import { useLocale } from '../../../locales/i18n';
import { lessonAnchor } from '../../lessons/anchors';
import { viewOf, type Hue } from './views';

function Action(props: {
  hue: Hue;
  icon: ReactNode;
  label: string;
  short: string;
  count?: string;
  title?: string;
  disabled?: boolean;
  onClick: (origin: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      className="mp-action"
      data-hue={props.hue}
      title={props.title}
      disabled={props.disabled}
      onClick={(event) => props.onClick(event.currentTarget)}
    >
      {props.icon}
      <span className="mp-label-long">{props.label}</span>
      <span className="mp-label-short">{props.short}</span>
      {props.count !== undefined && <span className="mp-action-count">{props.count}</span>}
    </button>
  );
}

export function ListActions(props: {
  filter: ModpackFilter;
  counts: ModpackRows['counts'] | null;
  /** Авто-перевод сборки доступен и сейчас не идёт: «Перевести заново». */
  canRedo: boolean;
  onRedoAll: () => void;
  /** «Исправить с ИИ» для выборки экрана (доступно, как и «Перевести заново», с авто-переводом). */
  onRepairAll: () => void;
  onKeepDrafts: () => void;
  onFixAll: () => void;
  onKeepNativeAll: (origin: HTMLElement) => void;
}) {
  const { t, language } = useLocale();
  const ws = t.modpacks.ws;
  const { counts, filter } = props;
  const number = (value: number) => value.toLocaleString(language);
  // Черновики — у «Авто-перевода» и «Исправленных» (там и черновики исправлений).
  const drafts = filter === 'machine' || filter === 'fixed' ? (counts?.drafts ?? 0) : 0;
  const stale = filter === 'stale' ? (counts?.stale ?? 0) : 0;
  const fixable = counts?.fixable ?? 0;
  const fixDrafts = counts?.fixDrafts ?? 0;
  const showFix = fixable > 0 || (viewOf(filter) === 'checks' && counts !== null);
  // С ИИ — там, где строки с ошибками: «Проверка», устаревшие переводы модов, изменившиеся.
  const repairable =
    props.canRedo && (viewOf(filter) === 'checks' || filter === 'stale' || filter === 'changed')
      ? (counts?.repairable ?? 0)
      : 0;
  if (!showFix && drafts === 0 && stale === 0 && repairable === 0) return null;
  return (
    <div
      className="mp-bulk"
      role="toolbar"
      aria-label={ws.bulkLabel}
      {...lessonAnchor('modpack.bulk')}
    >
      {showFix && (
        <Action
          hue="success"
          icon={<Wand2 size={13} />}
          label={ws.fix.label}
          short={ws.fix.short}
          {...(fixable > 0 ? { count: number(fixable) } : {})}
          title={
            fixable === 0
              ? ws.fix.none
              : fixDrafts > 0
                ? `${ws.fix.hint}\n${ws.fix.hintDrafts(fixDrafts)}`
                : ws.fix.hint
          }
          disabled={fixable === 0}
          onClick={props.onFixAll}
        />
      )}
      {repairable > 0 && (
        <Action
          hue="ai"
          icon={<Sparkles size={13} />}
          label={ws.repair.action}
          short={ws.repair.short}
          count={number(repairable)}
          title={ws.repair.hint}
          onClick={props.onRepairAll}
        />
      )}
      {filter === 'machine' && drafts > 0 && props.canRedo && (
        <Action
          hue="ai"
          icon={<RotateCcw size={13} />}
          label={t.editor.redoMachine}
          short={ws.row.redo}
          onClick={props.onRedoAll}
        />
      )}
      {drafts > 0 && (
        <Action
          hue="ai"
          icon={<CheckCheck size={13} />}
          label={t.editor.acceptAll}
          short={t.editor.acceptAll}
          onClick={props.onKeepDrafts}
        />
      )}
      {stale > 0 && (
        <Action
          hue="success"
          icon={<PackageCheck size={13} />}
          label={ws.decide.keepNativeLabel}
          short={ws.decide.keepNativeShort}
          count={number(stale)}
          title={ws.decide.keepNativeHint}
          onClick={props.onKeepNativeAll}
        />
      )}
    </div>
  );
}
