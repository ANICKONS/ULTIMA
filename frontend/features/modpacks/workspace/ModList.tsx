// Колонка модов: вся сборка, категории (разделители MO2 автора сборки) и моды в порядке
// загрузки. У мода — полоска готовности и сколько строк ждёт перевода. Нажатие на категорию
// сворачивает или раскрывает её с первого раза; раскрытая выбирается, если выбор ещё не в ней
// (сама категория или её мод), свёрнутая выбор не меняет. Категория мода, выбранного не отсюда
// (переход из «Изменений»), раскрывается сама; во время поиска раскрыты все. Ветка с выбором
// выделена рамкой, ярким заголовком и линией дерева, выбранный мод — чертой на этой линии.
// Если у модов есть меню настроек (MCM), под «Всей сборкой» — ветка «Меню модов»: строки меню
// всех модов, а в ней — моды с меню.
import { Check, ChevronRight, Layers, Search, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ModpackMod, ModpackScope } from '@shared/modpacks';
import { ICON_SM, ICON_XS } from '../../../design/cx';
import { Spinner } from '../../../design/primitives/Spinner';
import { useLocale } from '../../../locales/i18n';
import { lessonAnchor } from '../../lessons/anchors';

interface Group {
  name: string | null;
  mods: ModpackMod[];
  strings: number;
  done: number;
  queued: number;
}

function groupsOf(mods: readonly ModpackMod[]): Group[] {
  const groups: Group[] = [];
  const byName = new Map<string | null, Group>();
  for (const mod of mods) {
    let group = byName.get(mod.category);
    if (group === undefined) {
      group = { name: mod.category, mods: [], strings: 0, done: 0, queued: 0 };
      byName.set(mod.category, group);
      groups.push(group);
    }
    group.mods.push(mod);
    group.strings += mod.strings;
    group.done += mod.done;
    group.queued += mod.queued;
  }
  return groups;
}

function Bar({ done, total }: { done: number; total: number }) {
  return (
    <span className="mp-mod-bar" aria-hidden>
      <span style={{ width: `${total === 0 ? 100 : Math.round((done / total) * 100)}%` }} />
    </span>
  );
}

function Count({ queued }: { queued: number }) {
  const { t, language } = useLocale();
  return queued > 0 ? (
    <span className="mp-mod-queued" title={t.modpacks.ws.modQueued(queued)}>
      {queued.toLocaleString(language)}
    </span>
  ) : (
    <span className="flex flex-none" title={t.modpacks.ws.modDone}>
      <Check {...ICON_XS} className="text-success" />
    </span>
  );
}

export function ModList(props: {
  mods: readonly ModpackMod[] | null;
  scope: ModpackScope;
  onScope: (scope: ModpackScope) => void;
}) {
  const { t } = useLocale();
  const ws = t.modpacks.ws;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string | null>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const needle = query.trim().toLowerCase();
  // Моды с меню настроек и сколько в меню всего.
  const menus = useMemo(() => {
    const mods = (props.mods ?? []).filter((mod) => mod.menu !== null);
    const total = mods.reduce(
      (sum, mod) => ({
        strings: sum.strings + (mod.menu?.strings ?? 0),
        done: sum.done + (mod.menu?.done ?? 0),
        queued: sum.queued + (mod.menu?.queued ?? 0),
      }),
      { strings: 0, done: 0, queued: 0 },
    );
    return {
      total,
      mods: needle === '' ? mods : mods.filter((mod) => mod.name.toLowerCase().includes(needle)),
    };
  }, [props.mods, needle]);
  const groups = useMemo(() => {
    const all = groupsOf(props.mods ?? []);
    if (needle === '') return all;
    return all
      .map((group) => ({
        ...group,
        mods: group.mods.filter((mod) => mod.name.toLowerCase().includes(needle)),
      }))
      .filter((group) => group.mods.length > 0);
  }, [props.mods, needle]);
  const total = useMemo(
    () =>
      (props.mods ?? []).reduce(
        (sum, mod) => ({
          strings: sum.strings + mod.strings,
          done: sum.done + mod.done,
          queued: sum.queued + mod.queued,
        }),
        { strings: 0, done: 0, queued: 0 },
      ),
    [props.mods],
  );
  const scope = props.scope;
  const inMenu = scope.kind === 'menu';
  // Выбрано меню (не отсюда) — ветка меню раскрыта.
  const [shownMenu, setShownMenu] = useState(inMenu);
  if (inMenu !== shownMenu) {
    setShownMenu(inMenu);
    if (inMenu && !menuOpen) setMenuOpen(true);
  }
  // Категория выбранного мода раскрыта: выбранное всегда видно.
  const selectedCategory =
    scope.kind === 'category'
      ? scope.name
      : scope.kind === 'mod'
        ? props.mods?.find((mod) => mod.index === scope.mod)?.category
        : undefined;
  // Выбранное стало другим — его категория раскрыта (сброс во время отрисовки, без эффекта).
  const [shown, setShown] = useState(selectedCategory);
  if (selectedCategory !== shown) {
    setShown(selectedCategory);
    if (selectedCategory !== undefined && !open.has(selectedCategory)) {
      setOpen(new Set(open).add(selectedCategory));
    }
  }
  const pick = (name: string | null) => {
    const next = new Set(open);
    if (next.has(name)) {
      next.delete(name);
      setOpen(next);
      return;
    }
    next.add(name);
    setOpen(next);
    if (selectedCategory === undefined || selectedCategory !== name) {
      props.onScope({ kind: 'category', name });
    }
  };

  return (
    <aside className="mp-side" {...lessonAnchor('modpack.mods')}>
      <div className="flex-none p-3 pb-2">
        <label className="mat-field flex h-9 items-center gap-2 px-3">
          <Search {...ICON_SM} className="flex-none text-fg-3" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setQuery('');
            }}
            placeholder={ws.searchMods}
            className="min-w-0 flex-1 bg-transparent text-label outline-none placeholder:text-fg-3"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <button
          type="button"
          className="mp-mod"
          aria-pressed={props.scope.kind === 'all'}
          onClick={() => props.onScope({ kind: 'all' })}
        >
          <span className="flex w-full items-center gap-2">
            <Layers {...ICON_SM} className="flex-none text-fg-3" />
            <span className="min-w-0 flex-1 truncate text-label font-semibold text-fg">
              {ws.allMods}
            </span>
            <Count queued={total.queued} />
          </span>
          <Bar done={total.done} total={total.strings} />
        </button>
        {menus.total.strings > 0 && (needle === '' || menus.mods.length > 0) && (
          <MenuBranch
            mods={menus.mods}
            total={menus.total}
            scope={scope}
            expanded={needle !== '' || menuOpen}
            onToggle={() => {
              if (menuOpen) {
                setMenuOpen(false);
                return;
              }
              setMenuOpen(true);
              if (!inMenu) props.onScope({ kind: 'menu', mod: null });
            }}
            onScope={props.onScope}
          />
        )}
        {props.mods === null ? (
          <div className="grid h-24 place-items-center">
            <Spinner size={16} className="text-fg-3" />
          </div>
        ) : groups.length === 0 ? (
          <p className="px-3 pt-6 text-center text-caption text-fg-4">{ws.noMods}</p>
        ) : (
          groups.map((group) => {
            const expanded = needle !== '' || open.has(group.name);
            // Ветка, где выбор (сама категория или её мод), — рамкой, ярким заголовком и линией
            // дерева: видно, в каком разделе находишься.
            const active = selectedCategory !== undefined && selectedCategory === group.name;
            return (
              <div
                key={group.name ?? ''}
                className="mp-group"
                data-open={expanded || undefined}
                data-active={active || undefined}
              >
                <button
                  type="button"
                  className="mp-category"
                  aria-expanded={expanded}
                  aria-pressed={props.scope.kind === 'category' && props.scope.name === group.name}
                  onClick={() => pick(group.name)}
                >
                  <ChevronRight size={12} strokeWidth={2.2} className="mp-category-chevron" />
                  <span className="min-w-0 flex-1 truncate">{group.name ?? ws.noCategory}</span>
                  <Count queued={group.queued} />
                </button>
                {expanded && (
                  <div className="mp-group-mods">
                    {group.mods.map((mod) => (
                      <button
                        key={mod.index}
                        type="button"
                        className="mp-mod"
                        aria-pressed={props.scope.kind === 'mod' && props.scope.mod === mod.index}
                        title={mod.name}
                        onClick={() => props.onScope({ kind: 'mod', mod: mod.index })}
                      >
                        <span className="flex w-full items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-label text-fg-2">
                            {mod.name}
                          </span>
                          <Count queued={mod.queued} />
                        </span>
                        <Bar done={mod.done} total={mod.strings} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}

/** Ветка «Меню модов»: строки меню настроек всех модов, внутри — моды с меню. */
function MenuBranch(props: {
  mods: readonly ModpackMod[];
  total: { strings: number; done: number; queued: number };
  scope: ModpackScope;
  expanded: boolean;
  onToggle: () => void;
  onScope: (scope: ModpackScope) => void;
}) {
  const t = useLocale().t;
  const { scope } = props;
  return (
    <div
      className="mp-group mp-menu-group"
      {...lessonAnchor('modpack.menus')}
      data-open={props.expanded || undefined}
      data-active={scope.kind === 'menu' || undefined}
    >
      <button
        type="button"
        className="mp-category"
        aria-expanded={props.expanded}
        aria-pressed={scope.kind === 'menu' && scope.mod === null}
        title={t.menu.allHint}
        onClick={props.onToggle}
      >
        <ChevronRight size={12} strokeWidth={2.2} className="mp-category-chevron" />
        <SlidersHorizontal size={13} strokeWidth={2} className="mp-menu-icon" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t.menu.all}</span>
        <Count queued={props.total.queued} />
      </button>
      {props.expanded && (
        <div className="mp-group-mods">
          {props.mods.map((mod) => (
            <button
              key={mod.index}
              type="button"
              className="mp-mod"
              aria-pressed={scope.kind === 'menu' && scope.mod === mod.index}
              title={mod.name}
              onClick={() => props.onScope({ kind: 'menu', mod: mod.index })}
            >
              <span className="flex w-full items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-label text-fg-2">{mod.name}</span>
                <Count queued={mod.menu?.queued ?? 0} />
              </span>
              <Bar done={mod.menu?.done ?? 0} total={mod.menu?.strings ?? 0} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
