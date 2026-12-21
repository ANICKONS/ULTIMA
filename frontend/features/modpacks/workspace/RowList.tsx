// Таблица строк сборки — как в редакторе проекта: точка состояния, оригинал с подсветкой
// разметки и поле перевода. Виртуальный список на всю выборку, строки приходят страницами по
// мере прокрутки. Правка сохраняется через паузу после ввода или при уходе из поля
// (workspace-store.ts); пустое поле возвращает строку в очередь.
//
// Строка сама говорит, что с ней: под полем — полоса в тоне состояния (как «Черновик ИИ» в
// редакторе); её одно-два действия видны при наведении, фокусе и у выбранной строки. Прежний
// перевод или перевод мода — тусклой подсказкой в пустом поле, а у выбранной строки — читаемой
// строкой под полосой (поле пустое — для своего перевода). Имя мода — разделителем над первой
// строкой мода, а не под каждой. Строки меню настроек мода (MCM) идут после текстов мода, под
// разделителем с путём в меню («Мод › Меню настроек › Вкладка»), и подписаны, что это за поле.
// Действия ко всем строкам экрана — плавающей панелью внизу списка. Панель справа —
// подробности. Ctrl+↓ / Ctrl+↑ — к полю следующей или предыдущей строки, стрелки вне поля —
// выбор строки.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Check,
  CheckCheck,
  Copy,
  Eraser,
  GitCompareArrows,
  History,
  Package,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  Wand2,
} from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { MODPACK_FIX_ENGINE, type ModpackDecision, type ModpackRow } from '@shared/modpacks';
import { EmptyState } from '../../../design/primitives/Controls';
import { Spinner } from '../../../design/primitives/Spinner';
import { useT } from '../../../locales/i18n';
import { useStore } from '../../../shared/store';
import { replaceFieldText } from '../../editor/field-text';
import { menuGroup, menuGroupKey, menuGroupLabel, menuRole } from '../../editor/menu-place';
import { MenuRoleLabel } from '../../editor/MenuRoleLabel';
import { Highlighted, RowAction } from '../../editor/StringRow';
import { PAGE_SIZE, type Workspace } from './workspace-store';
import { lessonAnchor } from '../../lessons/anchors';

const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();

/** Что строка может сделать сама: решения по сверке, «Заново» и прежний перевод в поле. */
export interface RowHandlers {
  onDecide: (key: string, decision: ModpackDecision) => void;
  /** «Заново» у черновика и неудачи (`failed`); нет — авто-перевод сборки недоступен. */
  onRedo: ((key: string, failed: boolean) => void) | undefined;
  /** «С ИИ»: перевести заново с опорой на прежний перевод; нет — авто-перевод недоступен. */
  onRepair: ((key: string) => void) | undefined;
}

interface BarAction {
  id: string;
  label: string;
  hint: string;
  icon: ReactNode;
  kind?: 'fix' | 'ai';
  run: () => void;
}

interface Bar {
  tone: 'ai' | 'warning' | 'orange' | 'danger' | 'quiet';
  icon: ReactNode;
  label: string;
  title?: string;
  /** Прежний перевод или перевод мода — под полосой. */
  note?: { label: string; text: string };
  actions: BarAction[];
}

const ICON = { size: 12, strokeWidth: 2.2, 'aria-hidden': true } as const;

/** Полоса под полем для строки; строке без дела (переведена, ждёт перевода) — `null`. */
function useBar(
  row: ModpackRow,
  modName: (index: number) => string,
  handlers: RowHandlers,
  setText: (text: string) => void,
): Bar | null {
  const t = useT();
  const ws = t.modpacks.ws;
  const bar = ws.row;
  const draft = t.editor.draft;
  const decide = (decision: ModpackDecision) => () => handlers.onDecide(row.key, decision);
  // Черновик из «Исправить» одной строке не нужен: «Оставить» у перевода мода — то же самое.
  const fix: BarAction[] =
    row.fix === 'exact'
      ? [
          {
            id: 'fix',
            label: bar.fix,
            hint: bar.fixHint,
            icon: <Wand2 {...ICON} />,
            kind: 'fix',
            run: decide('fix'),
          },
        ]
      : [];
  // С ИИ — у строк с ошибкой и изменившихся, если «Исправить» само не справится.
  const repairable =
    row.state === 'stale' ||
    row.state === 'changed' ||
    (row.state === 'translated' && row.issues.length > 0);
  const repair: BarAction[] =
    handlers.onRepair === undefined || !repairable || row.fix === 'exact'
      ? []
      : [
          {
            id: 'repair',
            label: t.modpacks.ws.repair.short,
            hint: t.modpacks.ws.repair.hint,
            icon: <Sparkles {...ICON} />,
            kind: 'ai',
            run: () => handlers.onRepair?.(row.key),
          },
        ];
  const redo = (): BarAction[] =>
    handlers.onRedo === undefined
      ? []
      : [
          {
            id: 'redo',
            label: bar.redo,
            hint: bar.redoHint,
            icon: <RotateCcw {...ICON} />,
            run: () => handlers.onRedo?.(row.key, row.state === 'failed'),
          },
        ];
  if (row.state === 'translated' && row.issues.length > 0) {
    return {
      tone: 'danger',
      icon: <TriangleAlert {...ICON} />,
      label: row.issues.map((issue) => bar.issue[issue]).join(' · '),
      title: row.issues.map((issue) => ws.detail.issues[issue]).join('\n'),
      actions: [...fix, ...repair],
    };
  }
  if (row.state === 'translated' && row.origin === 'ai') {
    const fromMod = row.engine === MODPACK_FIX_ENGINE;
    return {
      tone: 'ai',
      icon: fromMod ? <Package {...ICON} /> : <Sparkles {...ICON} />,
      label: fromMod ? bar.fixDraft : row.fixed === 'ai' ? bar.repairDraft : draft.label,
      ...(fromMod ? { title: bar.fixDraftHint } : {}),
      actions: [
        {
          id: 'keep',
          label: draft.keep,
          hint: draft.keepHint,
          icon: <Check {...ICON} />,
          run: decide('review'),
        },
        ...redo(),
      ],
    };
  }
  // Перевод самого мода строки: мод уже назван разделителем, тусклый текст и точка говорят
  // остальное. Перевод из другого мода (русификатора) — подписан.
  if (row.state === 'native' && row.native !== null && row.native.mod !== row.mod) {
    return {
      tone: 'quiet',
      icon: <Package {...ICON} />,
      label: bar.native(modName(row.native.mod)),
      actions: [],
    };
  }
  if (row.state === 'changed' && row.previous !== null) {
    const earlier = row.previous.translation;
    return {
      tone: 'warning',
      icon: <GitCompareArrows {...ICON} />,
      label: bar.changed,
      note: { label: bar.previous, text: earlier },
      actions: [
        ...fix,
        {
          id: 'earlier',
          label: bar.useEarlier,
          hint: bar.useEarlierHint,
          icon: <History {...ICON} />,
          run: () => setText(earlier),
        },
        ...repair,
      ],
    };
  }
  if (row.state === 'stale' && row.native !== null) {
    const outdated = row.native.issues.includes('outdated');
    return {
      tone: 'orange',
      icon: <Package {...ICON} />,
      label: outdated ? bar.staleOutdated : bar.staleBroken,
      title: row.native.issues.map((issue) => ws.detail.issues[issue]).join('\n'),
      note: { label: bar.inMod, text: row.native.text },
      actions: [
        ...fix,
        {
          id: 'keep-native',
          label: bar.keepNative,
          hint: bar.keepNativeHint,
          icon: <Check {...ICON} />,
          run: decide('keep-native'),
        },
        ...repair,
      ],
    };
  }
  if (row.state === 'failed') {
    return {
      tone: 'danger',
      icon: <TriangleAlert {...ICON} />,
      label: bar.failed(t.editor.auto.failure[row.failure ?? 'engine']),
      actions: redo(),
    };
  }
  return null;
}

const Row = memo(function Row(props: {
  row: ModpackRow;
  workspace: Workspace;
  selected: boolean;
  query: string;
  modName: (index: number) => string;
  handlers: RowHandlers;
  /** Нажали на строку или в её поле — строка выбрана, подробности справа открыты. */
  onSelect: (row: ModpackRow) => void;
  onNavigate: (key: string, direction: 1 | -1) => void;
}) {
  const t = useT();
  const ws = t.modpacks.ws;
  const actions = t.editor.rowActions;
  const { row, workspace } = props;
  const draft = useStore(workspace.drafts, (map) => map.get(row.key));
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const value = draft ?? row.translation ?? '';
  const editing = draft !== undefined;
  const machine = !editing && row.state === 'translated' && row.origin === 'ai';
  const fromMod = !editing && row.state === 'native';
  const done = value.trim() !== '';
  const issue = !editing && (row.issues.length > 0 || row.state === 'failed');

  const setText = (text: string) => {
    const field = fieldRef.current;
    if (field === null) workspace.edit(row.key, text);
    else replaceFieldText(field, text, () => workspace.edit(row.key, text));
  };
  // Пока человек печатает, полоса молчит: она описывает сохранённую строку.
  const bar = useBar(row, props.modName, props.handlers, setText);
  const shown = editing ? null : bar;
  // Прежний перевод или перевод мода: у невыбранной строки — тусклой подсказкой в пустом поле
  // (список короче), у выбранной — читаемой строкой под полосой, а поле — для своего перевода.
  const suggestion = shown?.note !== undefined && !props.selected ? shown.note : null;
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && !event.shiftKey && !event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      props.onNavigate(row.key, 1);
    } else if (ctrl && !event.shiftKey && !event.altKey && event.key === 'ArrowUp') {
      event.preventDefault();
      props.onNavigate(row.key, -1);
    } else if (ctrl && event.shiftKey && event.code === 'KeyC') {
      event.preventDefault();
      setText(row.text);
    } else if (event.key === 'Escape') {
      event.currentTarget.blur();
    }
  };

  return (
    <div
      role="option"
      aria-selected={props.selected}
      data-key={row.key}
      className="editor-row mp-edit-row"
      data-translated={done || undefined}
      data-machine={machine || undefined}
      data-issue={issue || undefined}
      onClick={() => props.onSelect(row)}
    >
      <span className="editor-frost" aria-hidden />
      <div className="row-number">
        <span
          className="mp-dot"
          data-state={editing ? 'translated' : row.state}
          data-origin={editing ? undefined : (row.origin ?? undefined)}
          data-machine={machine || undefined}
          data-fixed={(!editing && row.fixed !== null) || undefined}
          title={ws.states[row.state]}
        />
      </div>
      <div className="row-original">
        {/* Строка меню настроек: что это за поле — название настройки, подсказка, вариант. */}
        {row.menu !== null && (
          <MenuRoleLabel
            place={row.menu}
            label={menuRole(t.menu, row.menu, row.menuNames?.name ?? row.menu.name)}
            title={menuRole(t.menu, row.menu)}
            translated={row.translation !== null && row.translation.trim() !== ''}
          />
        )}
        <Highlighted text={row.text} query={props.query} />
      </div>
      <div className="row-translation">
        <div className="string-field" data-dim={fromMod || undefined}>
          {/* Подсказка — в слое подсветки, а не в placeholder: теги в ней подсвечены, как в
              оригинале слева, и их проще сравнить. Поле с ней всегда пустое. */}
          <div
            className="string-field-layer"
            aria-hidden
            data-suggestion={suggestion !== null || undefined}
          >
            <Highlighted text={suggestion?.text ?? value} query={props.query} />
            {/* Последний перенос строки textarea тоже занимает строку. */}
            {'\u200b'}
          </div>
          <textarea
            ref={fieldRef}
            className="string-field-input"
            data-key={row.key}
            rows={1}
            value={value}
            placeholder={suggestion?.text ?? t.editor.placeholder}
            data-suggestion={suggestion !== null || undefined}
            aria-label={ws.columns.translation}
            onChange={(event) => workspace.edit(row.key, event.target.value)}
            onFocus={() => props.onSelect(row)}
            onBlur={() => workspace.flush(row.key)}
            onKeyDown={onKeyDown}
          />
        </div>
        {shown !== null && (
          <>
            <div className="row-draft" data-tone={shown.tone} title={shown.title ?? shown.label}>
              {shown.icon}
              <span className="row-draft-label">{shown.label}</span>
              {shown.actions.length > 0 && (
                <span className="row-draft-actions">
                  {shown.actions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className="row-draft-action"
                      data-kind={action.kind}
                      title={action.hint}
                      onMouseDown={keepFocus}
                      onClick={action.run}
                    >
                      {action.icon}
                      {action.label}
                    </button>
                  ))}
                </span>
              )}
            </div>
            {/* Прежний перевод и перевод мода — у выбранной строки: остальные строки короче. */}
            {shown.note !== undefined && props.selected && (
              <p className="row-draft-note">
                <b>{shown.note.label}:</b> <Highlighted text={shown.note.text} query="" />
              </p>
            )}
          </>
        )}
      </div>
      <div className="row-actions">
        <RowAction
          label={actions.copyOriginal}
          onMouseDown={keepFocus}
          onClick={() => setText(row.text)}
        >
          <Copy size={14} strokeWidth={1.9} />
        </RowAction>
        <RowAction
          label={actions.clear}
          disabled={value === ''}
          onMouseDown={keepFocus}
          onClick={() => setText('')}
        >
          <Eraser size={14} strokeWidth={1.9} />
        </RowAction>
      </div>
    </div>
  );
});

export function RowList(props: {
  workspace: Workspace;
  handlers: RowHandlers;
  /** «Очистить всё»: перевод выборки — снова в очередь (решение по выборке экрана). */
  onClearAll: (origin: HTMLElement) => void;
  /** Открыть подробности строки: нажатием на строку, фокусом в её поле или Enter в списке. */
  onOpenDetail: () => void;
  /** Действия ко всем строкам экрана — плавающей панелью внизу списка (ListActions). */
  actions?: ReactNode;
}) {
  const { workspace } = props;
  const t = useT();
  const ws = t.modpacks.ws;
  const state = useSyncExternalStore(workspace.store.subscribe, workspace.store.get);
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = state.total ?? 0;
  const modName = (index: number) =>
    state.mods?.find((mod) => mod.index === index)?.name ?? `#${index}`;
  const scope = state.scope;
  const inMenu = scope.kind === 'menu';
  // Слева выбран один мод (или меню одного мода) — его имя в разделителе не нужно.
  const showMod = scope.kind !== 'mod' && !(scope.kind === 'menu' && scope.mod !== null);
  /** Группа строки: мод, а у строки меню — ещё вкладки и разделы над ней. */
  const groupOf = (row: ModpackRow): string =>
    `${row.mod}\u0001${row.menu === null ? '' : menuGroupKey(row.menu)}`;
  /**
   * Разделитель над первой строкой группы: имя мода, у строк меню — путь в меню. Строка перед
   * ней ещё не пришла — разделителя пока нет.
   */
  const headerOf = (
    row: ModpackRow,
    before: ModpackRow | null,
  ): { label: string; title: string; menu: boolean } | null => {
    if (before !== null && groupOf(before) === groupOf(row)) return null;
    if (row.menu === null) {
      return showMod && (before === null || before.mod !== row.mod)
        ? { label: modName(row.mod), title: modName(row.mod), menu: false }
        : null;
    }
    // «Мод › Меню настроек › Вкладка «Общее» › Раздел «Main»»: имена — в переводе, где их уже
    // перевели; в подсказке — как в оригинале.
    const menu = row.menu;
    const label = (names: readonly string[]) =>
      [
        ...(showMod ? [modName(row.mod)] : []),
        ...(inMenu ? [] : [t.menu.title]),
        menuGroupLabel(t.menu, menu, names),
      ].join(' › ');
    return {
      label: label(row.menuNames?.group ?? menuGroup(menu)),
      title: label(menuGroup(menu)),
      menu: true,
    };
  };

  // TanStack Virtual отдаёт функции, которые компилятор React не мемоизирует.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: total,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 64,
    overscan: 8,
  });
  const items = virtualizer.getVirtualItems();
  const rowAt = (index: number): ModpackRow | undefined =>
    state.pages.get(Math.floor(index / PAGE_SIZE))?.[index % PAGE_SIZE];

  // Видимые строки, которых ещё нет, — запросить их страницы.
  const first = items[0]?.index ?? 0;
  const last = items.at(-1)?.index ?? 0;
  useEffect(() => {
    if (total === 0) return;
    for (
      let page = Math.floor(first / PAGE_SIZE);
      page <= Math.floor(last / PAGE_SIZE);
      page += 1
    ) {
      workspace.ensurePage(page);
    }
  }, [workspace, first, last, total, state.generation]);

  // Другая выборка — к началу списка.
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [state.scope, state.filter, state.query]);

  const indexOf = (key: string): number => {
    for (let index = 0; index < total; index += 1) if (rowAt(index)?.key === key) return index;
    return -1;
  };
  const move = (direction: 1 | -1) => {
    const selected = state.selected;
    if (selected === null) return;
    const index = indexOf(selected.key);
    const next = index === -1 ? undefined : rowAt(index + direction);
    if (next === undefined) return;
    workspace.select(next);
    virtualizer.scrollToIndex(index + direction, { align: 'auto' });
  };
  // К полю соседней строки: прокрутить к ней и поставить курсор, когда она отрисуется.
  const navigate = (key: string, direction: 1 | -1) => {
    const index = indexOf(key);
    const next = index === -1 ? undefined : rowAt(index + direction);
    if (next === undefined) return;
    virtualizer.scrollToIndex(index + direction, { align: 'auto' });
    const focus = (attempt: number) =>
      requestAnimationFrame(() => {
        const field = scrollRef.current?.querySelector<HTMLTextAreaElement>(
          `textarea[data-key="${CSS.escape(next.key)}"]`,
        );
        if (field !== null && field !== undefined) field.focus();
        else if (attempt < 5) focus(attempt + 1);
      });
    focus(0);
  };

  return (
    <div
      className="mp-list relative flex min-h-0 min-w-0 flex-1 flex-col"
      {...lessonAnchor('modpack.rows')}
    >
      <div className="flex-none pr-[calc(1.25rem+10px)] pb-2 pl-5">
        {/* Шапка — те же колонки, что у строк: над быстрыми действиями строк («скопировать»,
            «очистить») — «Очистить всё». */}
        <div className="table-head mp-edit-head">
          <span />
          <span>{ws.columns.original}</span>
          <span className="table-head-translation">{ws.columns.translation}</span>
          <span className="mp-head-actions">
            <button
              type="button"
              className="row-action mp-clear-all"
              aria-label={t.editor.clearAll}
              title={ws.clearAllHint}
              disabled={total === 0}
              onClick={(event) => props.onClearAll(event.currentTarget)}
            >
              <Eraser size={14} strokeWidth={1.9} />
            </button>
          </span>
        </div>
      </div>
      <div
        ref={scrollRef}
        role="listbox"
        tabIndex={-1}
        aria-label={ws.columns.original}
        className="mp-list-scroll min-h-0 flex-1 overflow-y-auto outline-none [scrollbar-gutter:stable]"
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target === event.currentTarget) {
            if (state.selected !== null) props.onOpenDetail();
            return;
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          // В поле перевода стрелки двигают курсор.
          if ((event.target as HTMLElement).tagName === 'TEXTAREA') return;
          event.preventDefault();
          move(event.key === 'ArrowDown' ? 1 : -1);
        }}
      >
        {state.total === null ? (
          <div className="grid h-32 place-items-center">
            <Spinner size={18} className="text-fg-3" />
          </div>
        ) : total === 0 ? (
          state.query.trim() !== '' ? (
            <EmptyState icon={<Search size={22} />} title={ws.emptySearch} className="pt-24" />
          ) : state.filter === 'checks' ? (
            <EmptyState icon={<ShieldCheck size={22} />} title={ws.emptyChecks} className="pt-24" />
          ) : (
            <EmptyState icon={<CheckCheck size={22} />} title={ws.emptyRows} className="pt-24" />
          )
        ) : (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {items.map((item) => {
              const row = rowAt(item.index);
              // Строки идут мод за модом: имя мода — один раз, над первой его строкой.
              const before = item.index === 0 ? null : rowAt(item.index - 1);
              const group =
                row !== undefined && before !== undefined ? headerOf(row, before) : null;
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full px-5 pb-1.5"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {group !== null && (
                    <p
                      className="mp-row-group"
                      data-menu={group.menu || undefined}
                      title={group.title}
                    >
                      {group.menu && <SlidersHorizontal size={12} strokeWidth={2.2} aria-hidden />}
                      <span className="truncate">{group.label}</span>
                    </p>
                  )}
                  {row === undefined ? (
                    <div className="mp-row-skeleton" />
                  ) : (
                    <Row
                      row={row}
                      workspace={workspace}
                      selected={state.selected?.key === row.key}
                      query={state.query.trim().toLowerCase()}
                      modName={modName}
                      handlers={props.handlers}
                      onSelect={(picked) => {
                        if (workspace.store.get().selected?.key !== picked.key)
                          workspace.select(picked);
                        props.onOpenDetail();
                      }}
                      onNavigate={navigate}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {props.actions}
    </div>
  );
}
