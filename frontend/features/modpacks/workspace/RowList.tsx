// Таблица строк сборки — как в редакторе проекта: точка состояния, оригинал с подсветкой
// разметки и поле перевода. Виртуальный список на всю выборку, строки приходят страницами по
// мере прокрутки. Правка сохраняется через паузу после ввода или при уходе из поля
// (workspace-store.ts); пустое поле возвращает строку в очередь. Сверка выбранной строки — в
// панели справа. Ctrl+↓ / Ctrl+↑ — к полю следующей или предыдущей строки, стрелки вне поля —
// выбор строки.
import { useVirtualizer } from '@tanstack/react-virtual';
import { CheckCheck, Copy, Eraser, History, Search, Sparkles, Trash2 } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import type { ModpackRow } from '@shared/modpacks';
import { EmptyState } from '../../../design/primitives/Controls';
import { Spinner } from '../../../design/primitives/Spinner';
import { useT } from '../../../locales/i18n';
import { useStore } from '../../../shared/store';
import { replaceFieldText } from '../../editor/field-text';
import { Highlighted, RowAction } from '../../editor/StringRow';
import { PAGE_SIZE, type Workspace } from './workspace-store';
import { lessonAnchor } from '../../lessons/anchors';

const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();

const Row = memo(function Row(props: {
  row: ModpackRow;
  workspace: Workspace;
  selected: boolean;
  query: string;
  onSelect: (row: ModpackRow) => void;
  onNavigate: (key: string, direction: 1 | -1) => void;
  onReview: (key: string) => void;
}) {
  const t = useT();
  const ws = t.modpacks.ws;
  const actions = t.editor.rowActions;
  const { row, workspace } = props;
  const draft = useStore(workspace.drafts, (map) => map.get(row.key));
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const value = draft ?? row.translation ?? '';
  const machine = draft === undefined && row.state === 'translated' && row.origin === 'ai';
  const fromMod = draft === undefined && row.state === 'native';
  // Прежний перевод (английский с тех пор изменился) или перевод мода с замечаниями.
  const earlier =
    row.previous?.translation ?? (row.state === 'stale' ? (row.native?.text ?? null) : null);
  const done = value.trim() !== '';
  const issue = draft === undefined && (row.issues.length > 0 || row.state === 'failed');

  const setText = (text: string) => {
    const field = fieldRef.current;
    if (field === null) workspace.edit(row.key, text);
    else replaceFieldText(field, text, () => workspace.edit(row.key, text));
  };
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
      title={issue ? row.issues.map((item) => ws.detail.issues[item]).join('\n') : undefined}
      onClick={() => props.onSelect(row)}
    >
      <span className="editor-frost" aria-hidden />
      <div className="row-number">
        <span
          className="mp-dot"
          data-state={draft === undefined ? row.state : 'translated'}
          data-machine={machine || undefined}
          title={ws.states[row.state]}
        />
      </div>
      <div className="row-original">
        <Highlighted text={row.text} query={props.query} />
      </div>
      <div className="string-field" data-dim={fromMod || undefined}>
        <div className="string-field-layer" aria-hidden>
          <Highlighted text={value} query={props.query} />
          {/* Последний перенос строки textarea тоже занимает строку. */}
          {'\u200b'}
        </div>
        <textarea
          ref={fieldRef}
          className="string-field-input"
          data-key={row.key}
          rows={1}
          value={value}
          placeholder={earlier ?? t.editor.placeholder}
          aria-label={ws.columns.translation}
          onChange={(event) => workspace.edit(row.key, event.target.value)}
          onFocus={() => props.onSelect(row)}
          onBlur={() => workspace.flush(row.key)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="row-actions">
        {earlier !== null && !done && (
          <RowAction
            label={ws.edit.useEarlier}
            onMouseDown={keepFocus}
            onClick={() => setText(earlier)}
          >
            <History size={14} strokeWidth={1.9} />
          </RowAction>
        )}
        {machine && (
          <RowAction
            label={ws.decide.review}
            on
            tone="ai"
            onMouseDown={keepFocus}
            onClick={() => props.onReview(row.key)}
          >
            <Sparkles size={14} strokeWidth={1.9} />
          </RowAction>
        )}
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
  onReview: (key: string) => void;
  /** «Очистить всё»: перевод выборки — снова в очередь (решение по выборке экрана). */
  onClearAll: (origin: HTMLElement) => void;
}) {
  const { workspace } = props;
  const t = useT();
  const ws = t.modpacks.ws;
  const state = useSyncExternalStore(workspace.store.subscribe, workspace.store.get);
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = state.total ?? 0;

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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...lessonAnchor('modpack.rows')}>
      <div className="flex-none pr-[calc(1.25rem+10px)] pb-2 pl-5">
        <div className="table-head mp-edit-head">
          <span />
          <span>{ws.columns.original}</span>
          <span className="table-head-translation">{ws.columns.translation}</span>
          <span className="flex justify-end">
            <button
              type="button"
              className="head-action"
              disabled={total === 0}
              onClick={(event) => props.onClearAll(event.currentTarget)}
            >
              <Trash2 size={13} />
              {t.editor.clearAll}
            </button>
          </span>
        </div>
      </div>
      <div
        ref={scrollRef}
        role="listbox"
        tabIndex={-1}
        aria-label={ws.columns.original}
        className="min-h-0 flex-1 overflow-y-auto outline-none [scrollbar-gutter:stable]"
        onKeyDown={(event) => {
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
          ) : (
            <EmptyState icon={<CheckCheck size={22} />} title={ws.emptyRows} className="pt-24" />
          )
        ) : (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {items.map((item) => {
              const row = rowAt(item.index);
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full px-5 pb-2"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {row === undefined ? (
                    <div className="mp-row-skeleton" />
                  ) : (
                    <Row
                      row={row}
                      workspace={workspace}
                      selected={state.selected?.key === row.key}
                      query={state.query.trim().toLowerCase()}
                      onSelect={(picked) => {
                        if (workspace.store.get().selected?.key !== picked.key)
                          workspace.select(picked);
                      }}
                      onNavigate={navigate}
                      onReview={props.onReview}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
