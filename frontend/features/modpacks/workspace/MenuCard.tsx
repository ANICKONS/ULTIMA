// «В меню настроек» — карточка в панели справа у строки меню настроек мода (MCM): весь пункт
// меню (настройка, вкладка, раздел) так, как его покажет меню. Переведённые поля — переводом,
// остальные — тусклым оригиналом, поле выбранной строки выделено. Поля пункта — строки той же
// области меню с ключом элемента (`modpacks:rows`, область `menu` с `item`).
import { Link2Off, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GameId } from '@shared/games';
import type { MenuField } from '@shared/mod-menu';
import type { ModpackRow } from '@shared/modpacks';
import { useT } from '../../../locales/i18n';
import { call } from '../../../platform/ipc';
import { menuGroup, menuGroupLabel, menuOwner } from '../../editor/menu-place';
import { MenuAuthorWindow, type MenuAuthorSource } from '../../editor/MenuAuthorWindow';
import { Highlighted } from '../../editor/StringRow';

const CONFIRM: readonly MenuField[] = [
  'confirm-title',
  'confirm-message',
  'confirm-ok',
  'confirm-cancel',
];

export function MenuCard(props: { gameId: GameId; modpackId: string; row: ModpackRow }) {
  const t = useT();
  const { row, gameId, modpackId } = props;
  const place = row.menu;
  const item = place?.item ?? null;
  const [loaded, setLoaded] = useState<{ item: string; rows: readonly ModpackRow[] } | null>(null);
  /** «Попросить автора»: кнопка, из которой окно выросло; `false` — окно закрыто. */
  const [authorFrom, setAuthorFrom] = useState<HTMLElement | false>(false);
  const closeAuthor = useCallback(() => setAuthorFrom(false), []);
  const authorSource = useMemo<MenuAuthorSource>(
    () => ({
      load: async () => (await call('modpacks:menuRequests', { gameId, modpackId })).requests,
      save: async (owner) =>
        (await call('modpacks:saveMenuFile', { gameId, modpackId, owner })).path,
      reveal: (path) => void call('modpacks:revealOutput', { path }).catch(() => undefined),
    }),
    [gameId, modpackId],
  );
  // Поля пункта — заново, когда выбрали другую строку или у этой сменился перевод.
  useEffect(() => {
    if (item === null) return undefined;
    let alive = true;
    call('modpacks:rows', {
      gameId,
      modpackId,
      scope: { kind: 'menu', mod: row.mod, item },
      filter: 'all',
      query: '',
      offset: 0,
      limit: 200,
    })
      .then((result) => {
        if (alive) setLoaded({ item, rows: result.rows });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gameId, modpackId, row.mod, item, row.key, row.translation]);
  if (place === null) return null;

  // Выбранная строка — как сейчас в панели (её перевод мог только что смениться).
  const rows = (loaded?.item === place.item ? loaded.rows : [row]).map((field) =>
    field.key === row.key ? row : field,
  );
  const of = (field: MenuField) => rows.filter((item) => item.menu?.field === field);
  const name = of('name')[0];
  const choices = of('choice');
  const label = of('label')[0];
  const confirm = CONFIRM.map((field) => of(field)[0]).filter((item) => item !== undefined);
  // Где пункт: «Настройка · Вкладка «Общее» › Раздел «Main»». Имена — в переводе, где их уже
  // перевели; у вкладки и раздела в группе есть и он сам — над ним только то, что выше.
  const own = (place.kind === 'tab' || place.kind === 'section') && place.name !== null;
  const above = (names: readonly string[]) =>
    menuGroupLabel(t.menu, place, own ? names.slice(0, -1) : names);
  const path = above(row.menuNames?.group ?? menuGroup(place));
  const pathOriginal = above(menuGroup(place));

  return (
    <section className="mp-block mp-menu-block">
      <p className="mp-block-label" data-hue="menu">
        <SlidersHorizontal size={12} strokeWidth={2.2} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t.menu.card}</span>
      </p>
      <p className="mp-menu-path" title={pathOriginal}>
        {t.menu.kinds[place.kind]}
        {place.kind !== 'mod' && ` · ${path}`}
      </p>
      <div className="mp-menu-card" title={t.menu.cardHint}>
        {name !== undefined ? (
          <Field row={name} current={row.key} className="mp-menu-name" />
        ) : (
          place.name !== null && <p className="mp-menu-name">{row.menuNames?.name ?? place.name}</p>
        )}
        {of('description').map((field) => (
          <Field key={field.key} row={field} current={row.key} className="mp-menu-text" />
        ))}
        {of('tooltip').map((field) => (
          <Field key={field.key} row={field} current={row.key} className="mp-menu-tip" />
        ))}
        {choices.length > 0 && (
          <div className="mp-menu-choices">
            {choices.map((field) => (
              <Field key={field.key} row={field} current={row.key} className="mp-menu-choice" />
            ))}
          </div>
        )}
        {label !== undefined && (
          <div className="flex">
            <Field row={label} current={row.key} className="mp-menu-button" />
          </div>
        )}
        {confirm.length > 0 && (
          <div className="mp-menu-confirm">
            <p className="mp-menu-confirm-label">{t.menu.confirm}</p>
            {confirm.map((field) => (
              <Field
                key={field.key}
                row={field}
                current={row.key}
                className={
                  field.menu?.field === 'confirm-title'
                    ? 'mp-menu-name'
                    : field.menu?.field === 'confirm-message'
                      ? 'mp-menu-text'
                      : 'mp-menu-button'
                }
              />
            ))}
          </div>
        )}
      </div>
      {/* Поле без кода перевода в файле меню мода: одна строка под карточкой и просьба к автору. */}
      {place.noHandle === true && (
        <div className="mp-menu-note">
          <p className="mp-menu-note-text" title={t.menu.noHandle.hint}>
            <Link2Off size={12} strokeWidth={2.2} className="mt-[3px] flex-none" aria-hidden />
            <span className="min-w-0 flex-1">{t.menu.noHandle.card}</span>
          </p>
          <button
            type="button"
            className="list-note-action"
            title={t.menu.noHandle.askHint}
            onClick={(event) => setAuthorFrom(event.currentTarget)}
          >
            {t.menu.noHandle.ask}
          </button>
        </div>
      )}
      <MenuAuthorWindow
        open={authorFrom !== false}
        onClose={closeAuthor}
        origin={authorFrom === false ? null : authorFrom}
        source={authorSource}
        owner={menuOwner(place)}
      />
    </section>
  );
}

/** Поле пункта: перевод, а без него — тусклый оригинал; поле выбранной строки выделено. */
function Field(props: { row: ModpackRow; current: string; className: string }) {
  const { row } = props;
  const text = row.translation !== null && row.translation.trim() !== '' ? row.translation : null;
  return (
    <span
      className={props.className}
      data-field
      data-current={row.key === props.current || undefined}
      data-original={text === null || undefined}
      title={text === null ? undefined : row.text}
    >
      <Highlighted text={text ?? row.text} query="" />
    </span>
  );
}
