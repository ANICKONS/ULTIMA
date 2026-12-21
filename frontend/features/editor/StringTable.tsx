// Таблица строк: виртуальный список (TanStack Virtual) с измерением высоты строк — поле
// перевода растёт с текстом. Список строк фильтра берётся из стора и не меняется от ввода,
// поэтому строка не уезжает из-под курсора; поиск фильтрует его здесь. В части «Меню
// настроек» над первой строкой вкладки (раздела) — разделитель с её путём в меню.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  CheckCheck,
  EyeOff,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Button } from '../../design/primitives/Button';
import { EmptyState } from '../../design/primitives/Controls';
import { useT } from '../../locales/i18n';
import type { MenuPlace } from '@shared/mod-menu';
import type { EditorFilter, EditorStore } from './editor-store';
import { menuGroupKey, menuGroupLabel } from './menu-place';
import { StringRow, type RowNavigation } from './StringRow';
import { lessonAnchor } from '../lessons/anchors';

export interface FocusRequest {
  key: string;
  /** Новый запрос с тем же ключом — снова фокус. */
  id: number;
}

const matches = (text: string, query: string): boolean => text.toLowerCase().includes(query);

export const StringTable = memo(function StringTable(props: {
  store: EditorStore;
  query: string;
  focusRequest: FocusRequest | null;
  /** Строки нет в текущем фильтре или поиске: экран сбрасывает их и повторяет запрос. */
  onFocusMissing: (key: string) => void;
}) {
  const t = useT();
  const { store } = props;
  const scope = useSyncExternalStore(store.subscribe, store.getScope);
  const filter: EditorFilter = useSyncExternalStore(
    store.subscribe,
    () => store.getSummary().filter,
  );
  const part = useSyncExternalStore(store.subscribe, () => store.getSummary().part);
  // Имена вкладок в разделителях — в переводе, если их уже перевели.
  const menuNames = useSyncExternalStore(store.subscribe, store.getMenuNames);
  /** Строка меню, первая под своими вкладками и разделами (над ней — разделитель); иначе `null`. */
  const groupAt = (index: number): MenuPlace | null => {
    if (part !== 'menu') return null;
    const place = store.getRow(keys[index] ?? '')?.menu ?? null;
    if (place === null) return null;
    const before = index === 0 ? null : (store.getRow(keys[index - 1] ?? '')?.menu ?? null);
    return before !== null && menuGroupKey(before) === menuGroupKey(place) ? null : place;
  };
  const query = props.query.toLowerCase();
  const keys = useMemo(
    () =>
      query === ''
        ? scope
        : scope.filter((key) => {
            const row = store.getRow(key);
            return row !== undefined && (matches(row.original, query) || matches(row.text, query));
          }),
    [store, scope, query],
  );

  // «Очистить всё» — переводы строк текущего списка (фильтр и поиск), с подтверждением.
  const [clearing, setClearing] = useState<HTMLElement | null>(null);
  const summaryTranslated = useSyncExternalStore(
    store.subscribe,
    () => store.getSummary().translated,
  );
  const translatedInList = useMemo(
    () => keys.filter((key) => store.getRow(key)?.translated === true).length,
    // Пересчёт и при смене числа переводов: ввод меняет его на ±1 раз в кадр.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, keys, summaryTranslated],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef(keys);
  useLayoutEffect(() => {
    keysRef.current = keys;
  }, [keys]);

  // TanStack Virtual отдаёт функции, которые компилятор React не мемоизирует; сборка без компилятора.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: keys.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 58,
    overscan: 6,
    getItemKey: (index) => keys[index] ?? index,
  });

  const focusKey = useCallback(
    (key: string): boolean => {
      const index = keysRef.current.indexOf(key);
      if (index === -1) return false;
      virtualizer.scrollToIndex(index, { align: 'center' });
      let tries = 0;
      const tick = () => {
        const field = scrollRef.current?.querySelector<HTMLTextAreaElement>(
          `textarea[data-key="${CSS.escape(key)}"]`,
        );
        if (field != null) {
          field.focus({ preventScroll: true });
          field.setSelectionRange(field.value.length, field.value.length);
        } else if (tries < 12) {
          tries += 1;
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
      return true;
    },
    [virtualizer],
  );

  const navigation = useMemo<RowNavigation>(
    () => ({
      next(fromKey, direction) {
        const list = keysRef.current;
        for (
          let index = list.indexOf(fromKey) + direction;
          index >= 0 && index < list.length;
          index += direction
        ) {
          const key = list[index];
          if (key !== undefined && store.getRow(key)?.translated === false) {
            focusKey(key);
            return;
          }
        }
      },
    }),
    [store, focusKey],
  );

  // Запрос фокуса ждёт, пока строка появится в списке: если её нет, экран один раз
  // сбрасывает фильтр и поиск, и запрос выполняется, когда список обновится.
  const { focusRequest, onFocusMissing } = props;
  const handled = useRef<{ id: number; reported: boolean; done: boolean } | null>(null);
  useEffect(() => {
    if (focusRequest === null) return;
    if (handled.current?.id !== focusRequest.id) {
      handled.current = { id: focusRequest.id, reported: false, done: false };
    }
    const state = handled.current;
    if (state.done) return;
    if (focusKey(focusRequest.key)) {
      state.done = true;
    } else if (!state.reported) {
      state.reported = true;
      onFocusMissing(focusRequest.key);
    }
  }, [focusRequest, keys, focusKey, onFocusMissing]);

  // Другой фильтр, часть или запрос — к началу списка. Скрытие строки список не прокручивает.
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [filter, part, query]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...lessonAnchor('editor.table')}>
      {/* Отступ справа — ширина полосы прокрутки списка: колонки шапки совпадают со строками. */}
      <div className="flex-none pr-[calc(1.25rem+10px)] pb-2 pl-5">
        <div className="table-head">
          <span className="pr-[10px] text-right">#</span>
          <span>{t.editor.columns.original}</span>
          <span className="table-head-translation">{t.editor.columns.translation}</span>
          <span className="flex justify-end">
            <button
              type="button"
              className="head-action"
              disabled={translatedInList === 0}
              onClick={(event) => setClearing(event.currentTarget)}
            >
              <Trash2 size={13} />
              {t.editor.clearAll}
            </button>
          </span>
        </div>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {keys.length === 0 ? (
          <EmptyRows filter={filter} searching={query !== ''} />
        ) : (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const key = keys[item.index];
              if (key === undefined) return null;
              const group = groupAt(item.index);
              // «Вкладка «Общее» › Раздел «Main»»: имена — в переводе, где их перевели; в
              // подсказке — как в оригинале.
              const groupName =
                group === null ? '' : menuGroupLabel(t.menu, group, menuNames.group(group));
              const groupOriginal = group === null ? '' : menuGroupLabel(t.menu, group);
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full px-5 pb-2"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {group !== null && (
                    <p className="menu-group" title={groupOriginal}>
                      <SlidersHorizontal size={12} strokeWidth={2.2} aria-hidden />
                      <span className="truncate">{groupName}</span>
                    </p>
                  )}
                  <StringRow store={store} rowKey={key} query={query} navigation={navigation} />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <FloatingWindow
        open={clearing !== null}
        onClose={() => setClearing(null)}
        origin={clearing}
        size="sm"
        icon={<Trash2 size={20} strokeWidth={1.6} />}
        title={t.editor.clearAllTitle}
        footer={
          <>
            <Button onClick={() => setClearing(null)}>{t.common.cancel}</Button>
            <Button
              variant="tinted"
              tone="danger"
              icon={<Trash2 size={14} />}
              onClick={() => {
                setClearing(null);
                store.clearMany(keysRef.current);
              }}
            >
              {t.editor.clearAllConfirm}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">{t.editor.clearAllText(translatedInList)}</p>
      </FloatingWindow>
    </div>
  );
});

function EmptyRows(props: { filter: EditorFilter; searching: boolean }) {
  const t = useT();
  if (props.searching) {
    return (
      <EmptyState icon={<Search size={22} />} title={t.editor.emptySearch} className="pt-24" />
    );
  }
  const icon =
    props.filter === 'bookmarked' ? (
      <Star size={22} />
    ) : props.filter === 'machine' ? (
      <Sparkles size={22} />
    ) : props.filter === 'hidden' ? (
      <EyeOff size={22} />
    ) : (
      <CheckCheck size={22} />
    );
  return <EmptyState icon={icon} title={t.editor.emptyFilter[props.filter]} className="pt-24" />;
}
