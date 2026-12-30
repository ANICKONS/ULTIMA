// Над таблицей сборки — панель фильтров: сверху вкладки вида («Все · Нужен перевод · Переведено
// · Авто-перевод · Проверка · Изменения»; «Авто-перевод» — пока есть черновики ИИ), под чертой — уточнения вкладки. Уточнение тише вкладки: без
// подложки, выбранное подчёркнуто линией своего цвета. У каждой вкладки и уточнения свой цвет —
// тот же, что у точки его строк (views.ts). Уточнение без строк не показывается (выбранное
// видно всегда). Действия к строкам — не здесь, а в шапке таблицы (ListActions).
import { ChevronRight, GitCompareArrows, Layers, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModpackFilter, ModpackMod, ModpackRows, ModpackScope } from '@shared/modpacks';
import { updateSettings, useSettings } from '../../../app/settings';
import { toastError } from '../../../app/toasts';
import { useLocale } from '../../../locales/i18n';
import { lessonAnchor, type LessonAnchor } from '../../lessons/anchors';
import { RichText } from '../../lessons/RichText';
import type { Changes } from './changes-store';
import { RevisionBar } from './RevisionBar';
import { FILTER_HUE, VIEW_FILTERS, VIEW_HUE, viewOf, type ModpackView } from './views';

type Counts = ModpackRows['counts'];

/** Вкладки, на которые показывают уроки. */
const VIEW_ANCHOR: Partial<Record<ModpackView, LessonAnchor>> = {
  done: 'modpack.view.done',
  checks: 'modpack.view.checks',
  changes: 'modpack.changes',
};

export function ViewBar(props: {
  filter: ModpackFilter;
  counts: Counts | null;
  /** Вид «Изменения» (ревизии сборки) вместо строк. */
  changesView: boolean;
  /** Ревизии есть — есть и вкладка «Изменения». */
  changes: Changes | null;
  changesCount: number | null;
  onFilter: (filter: ModpackFilter) => void;
  onChanges: (open: boolean) => void;
  /** Область слева: не вся сборка — путь к ней справа от вкладок («Вся сборка › раздел › мод»). */
  scope: ModpackScope;
  mods: readonly ModpackMod[] | null;
  onScope: (scope: ModpackScope) => void;
}) {
  const { t, language } = useLocale();
  const ws = t.modpacks.ws;
  const { counts, filter } = props;
  const count = (value: ModpackFilter) => counts?.[value] ?? 0;
  const number = (value: number) => value.toLocaleString(language);
  // Пояснение о черновиках закрыли крестиком — больше не показываем (общая настройка с редактором).
  const draftsNoteHidden = useSettings().onboarding.draftsNoteHidden;
  const view: ModpackView = props.changesView ? 'changes' : viewOf(filter);
  const hints: Partial<Record<ModpackFilter, string>> = ws.filterHints;

  const tab = (value: ModpackView, label: string, amount: number | null, icon?: ReactNode) => ({
    value,
    icon,
    label: (
      <span className="inline-flex items-center gap-1.5" title={ws.viewHints[value]}>
        {label}
        {amount !== null && <span className="mp-view-count">{number(amount)}</span>}
      </span>
    ),
  });
  const tabs = [
    tab('all', ws.views.all, counts === null ? null : count('all')),
    tab('queued', ws.views.queued, counts === null ? null : count('queued')),
    tab('done', ws.views.done, counts === null ? null : count('done')),
    // Черновики ИИ — только когда они есть (выбранная вкладка видна всегда).
    ...(count('machine') > 0 || view === 'machine'
      ? [tab('machine', ws.views.machine, count('machine'), <Sparkles size={13} />)]
      : []),
    tab(
      'checks',
      ws.views.checks,
      counts === null || count('checks') === 0 ? null : count('checks'),
      <ShieldCheck size={13} />,
    ),
    ...(props.changes === null
      ? []
      : [tab('changes', ws.views.changes, props.changesCount, <GitCompareArrows size={13} />)]),
  ];
  const pick = (next: ModpackView) => {
    if (next === 'changes') {
      props.onChanges(true);
      return;
    }
    props.onChanges(false);
    // Вкладка — вся её группа: нажатие на выбранную снимает уточнение.
    if (next !== filter) props.onFilter(next);
  };

  // Уточнения вкладки: без строк не показываются, выбранное — всегда.
  const refinements =
    view === 'queued' || view === 'done' || view === 'checks'
      ? VIEW_FILTERS[view].filter((value) => value === filter || count(value) > 0)
      : [];
  const drafts = filter === 'machine' ? count('machine') : 0;
  const sub = props.changesView ? props.changes !== null : refinements.length > 0;

  return (
    <div className="mp-viewbar mt-3" {...lessonAnchor('modpack.filters')}>
      <div className="mp-toolbar">
        <div className="mp-toolbar-top">
          <div role="radiogroup" aria-label={ws.viewsLabel} className="mp-views">
            {tabs.map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={item.value === view}
                className="mp-view"
                data-hue={VIEW_HUE[item.value]}
                {...(VIEW_ANCHOR[item.value] === undefined
                  ? {}
                  : lessonAnchor(VIEW_ANCHOR[item.value] as LessonAnchor))}
                onClick={() => pick(item.value)}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
          <ScopePath scope={props.scope} mods={props.mods} onScope={props.onScope} />
        </div>
        {sub && (
          <div className="mp-toolbar-sub" {...lessonAnchor('modpack.refine')}>
            {props.changesView && props.changes !== null ? (
              <RevisionBar changes={props.changes} />
            ) : (
              refinements.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  className="mp-sub"
                  data-hue={FILTER_HUE[value] ?? 'neutral'}
                  title={hints[value]}
                  // Нажатие на выбранное уточнение — снова вся вкладка.
                  onClick={() => props.onFilter(filter === value ? viewOf(value) : value)}
                >
                  <span className="mp-chip-dot" aria-hidden />
                  {ws.filters[value]}
                  <span className="mp-sub-count">{number(count(value))}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
      {/* Что такое черновики и что с ними делать — прямо над списком, как в редакторе. */}
      {!props.changesView && drafts > 0 && !draftsNoteHidden && (
        <div className="drafts-note">
          <Sparkles size={14} strokeWidth={1.9} className="flex-none" aria-hidden />
          <p className="min-w-0 flex-1">
            <RichText text={t.editor.draft.note} />
          </p>
          <button
            type="button"
            className="drafts-note-close"
            aria-label={t.editor.draft.noteClose}
            title={t.editor.draft.noteClose}
            onClick={() =>
              void updateSettings({ onboarding: { draftsNoteHidden: true } }).catch(
                (error: unknown) => toastError(error, t),
              )
            }
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Где сейчас таблица: «Вся сборка › раздел › мод». Вся сборка — пути нет. Крошки выше по пути —
 * ссылки: к разделу мода и ко всей сборке.
 */
function ScopePath(props: {
  scope: ModpackScope;
  mods: readonly ModpackMod[] | null;
  onScope: (scope: ModpackScope) => void;
}) {
  const { t } = useLocale();
  const ws = t.modpacks.ws;
  const menu = t.menu;
  const { scope } = props;
  if (scope.kind === 'all') return null;
  // Меню модов: «Вся сборка › Меню модов › мод».
  if (scope.kind === 'menu') {
    const menuMod =
      scope.mod === null ? null : (props.mods?.find((item) => item.index === scope.mod) ?? null);
    return (
      <nav className="mp-scope" aria-label={ws.scopeLabel}>
        <button
          type="button"
          className="mp-scope-link"
          title={ws.allMods}
          onClick={() => props.onScope({ kind: 'all' })}
        >
          <Layers size={13} className="flex-none" />
          <span className="truncate">{ws.allMods}</span>
        </button>
        <ChevronRight size={12} className="mp-scope-sep" aria-hidden />
        {menuMod === null ? (
          <span className="mp-scope-current" title={menu.all}>
            {menu.all}
          </span>
        ) : (
          <>
            <button
              type="button"
              className="mp-scope-link"
              title={menu.all}
              onClick={() => props.onScope({ kind: 'menu', mod: null })}
            >
              <span className="truncate">{menu.all}</span>
            </button>
            <ChevronRight size={12} className="mp-scope-sep" aria-hidden />
            <span className="mp-scope-current" title={menuMod.name}>
              {menuMod.name}
            </span>
          </>
        )}
      </nav>
    );
  }
  const mod =
    scope.kind === 'mod' ? (props.mods?.find((item) => item.index === scope.mod) ?? null) : null;
  // Раздел мода: мод ещё не загрузился — пути нет, без «#3».
  if (scope.kind === 'mod' && mod === null) return null;
  const category = scope.kind === 'category' ? scope.name : (mod?.category ?? null);
  const categoryName = category ?? ws.noCategory;
  return (
    <nav className="mp-scope" aria-label={ws.scopeLabel}>
      <button
        type="button"
        className="mp-scope-link"
        title={ws.allMods}
        onClick={() => props.onScope({ kind: 'all' })}
      >
        <Layers size={13} className="flex-none" />
        <span className="truncate">{ws.allMods}</span>
      </button>
      <ChevronRight size={12} className="mp-scope-sep" aria-hidden />
      {mod === null ? (
        <span className="mp-scope-current" title={categoryName}>
          {categoryName}
        </span>
      ) : (
        <>
          <button
            type="button"
            className="mp-scope-link"
            title={categoryName}
            onClick={() => props.onScope({ kind: 'category', name: category })}
          >
            <span className="truncate">{categoryName}</span>
          </button>
          <ChevronRight size={12} className="mp-scope-sep" aria-hidden />
          <span className="mp-scope-current" title={mod.name}>
            {mod.name}
          </span>
        </>
      )}
    </nav>
  );
}
