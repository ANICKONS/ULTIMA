// Вид «Изменения»: строки ревизии «было → стало» с подсветкой слов. Виртуальный список на всю
// выборку, изменения приходят страницами; выбранное — в панели справа.
import { useVirtualizer } from '@tanstack/react-virtual';
import { GitCompareArrows, Search } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { ModpackChange } from '@shared/modpacks';
import { EmptyState } from '../../../design/primitives/Controls';
import { Spinner } from '../../../design/primitives/Spinner';
import { useT } from '../../../locales/i18n';
import type { Changes } from './changes-store';
import { DiffText } from './DiffText';
import { PAGE_SIZE } from './workspace-store';

const Row = memo(function Row(props: {
  change: ModpackChange;
  selected: boolean;
  onSelect: (change: ModpackChange) => void;
}) {
  const { change } = props;
  const before = change.before ?? '';
  const after = change.after ?? '';
  return (
    <button
      type="button"
      role="option"
      aria-selected={props.selected}
      className="mp-row"
      onClick={() => props.onSelect(change)}
    >
      <span className="mp-dot" data-kind={change.kind} />
      {change.before === null ? (
        <span className="text-label text-fg-4">—</span>
      ) : (
        <span className="mp-text" data-dim>
          <DiffText before={before} after={after} side="before" />
        </span>
      )}
      {change.after === null ? (
        <span className="text-label text-fg-4">—</span>
      ) : (
        <span className="mp-text">
          <DiffText before={before} after={after} side="after" />
        </span>
      )}
    </button>
  );
});

export function ChangeList({ changes }: { changes: Changes }) {
  const t = useT();
  const rev = t.modpacks.ws.revision;
  const state = useSyncExternalStore(changes.store.subscribe, changes.store.get);
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = state.total ?? 0;

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: total,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 62,
    overscan: 8,
  });
  const items = virtualizer.getVirtualItems();
  const changeAt = (index: number): ModpackChange | undefined =>
    state.pages.get(Math.floor(index / PAGE_SIZE))?.[index % PAGE_SIZE];

  const first = items[0]?.index ?? 0;
  const last = items.at(-1)?.index ?? 0;
  useEffect(() => {
    if (total === 0) return;
    for (
      let page = Math.floor(first / PAGE_SIZE);
      page <= Math.floor(last / PAGE_SIZE);
      page += 1
    ) {
      changes.ensurePage(page);
    }
  }, [changes, first, last, total, state.generation]);

  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [state.revision, state.kind, state.scope, state.query]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex-none pr-[calc(1.25rem+10px)] pb-2 pl-5">
        <div className="mp-head">
          <span />
          <span>{rev.before}</span>
          <span>{rev.after}</span>
        </div>
      </div>
      <div
        ref={scrollRef}
        role="listbox"
        tabIndex={-1}
        aria-label={rev.title}
        className="min-h-0 flex-1 overflow-y-auto outline-none [scrollbar-gutter:stable]"
      >
        {state.total === null ? (
          <div className="grid h-32 place-items-center">
            <Spinner size={18} className="text-fg-3" />
          </div>
        ) : total === 0 ? (
          state.query.trim() !== '' ? (
            <EmptyState
              icon={<Search size={22} />}
              title={t.modpacks.ws.emptySearch}
              className="pt-24"
            />
          ) : (
            <EmptyState icon={<GitCompareArrows size={22} />} title={rev.none} className="pt-24" />
          )
        ) : (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {items.map((item) => {
              const change = changeAt(item.index);
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full px-5 pb-2"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {change === undefined ? (
                    <div className="mp-row-skeleton" />
                  ) : (
                    <Row
                      change={change}
                      selected={state.selected?.key === change.key}
                      onSelect={(picked) => changes.select(picked)}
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
