// Хаб: выбор игры. Список игр приходит от backend (`games:list`) — новая игра появится
// здесь сама, как только у неё будут модули в backend/games и frontend/games.
import { Plus, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useState, type CSSProperties } from 'react';
import { useGames } from '../../app/games';
import { GAME_ART_TRANSITION, openGame, usePreviousRoute } from '../../app/navigation';
import { sceneStore } from '../../app/scene';
import { updateSettings, useSettings } from '../../app/settings';
import { cx, ICON_SM } from '../../design/cx';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useT } from '../../locales/i18n';
import { call } from '../../platform/ipc';
import { BoostyIcon, DiscordIcon, GithubIcon, NexusIcon } from '../../shared/icons';
import { LINKS } from '../../shared/links';
import { lessonAnchor } from '../lessons/anchors';
import { useVersions } from '../lessons/beacons';
import { CAPSULE_WIDTH, GameCapsule } from './GameCapsule';

const SOCIAL = [
  { label: 'GitHub', url: LINKS.github, icon: GithubIcon, glow: '255 255 255' },
  { label: 'Discord', url: LINKS.discord, icon: DiscordIcon, glow: '88 101 242' },
  { label: 'Boosty', url: LINKS.boosty, icon: BoostyIcon, glow: '241 95 44' },
  { label: 'Nexus Mods', url: LINKS.nexus, icon: NexusIcon, glow: '217 143 64' },
] as const;

export function HubScreen() {
  const t = useT();
  // Версия — из самой программы (`app:info`): номер больше не нужно менять руками к выпуску.
  const version = useVersions()?.current ?? null;
  const games = useGames();
  const settings = useSettings();
  const previous = usePreviousRoute();
  const returningFrom = previous?.name === 'game' ? previous.gameId : null;
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLowerCase());

  useEffect(() => {
    sceneStore.set(returningFrom);
  }, [returningFrom]);

  const visible =
    search === ''
      ? games
      : games.filter((game) =>
          `${game.descriptor.name} ${game.descriptor.developer}`.toLowerCase().includes(search),
        );

  const open = (gameId: (typeof games)[number]['descriptor']['id'], element: HTMLElement) => {
    // Имя перехода — ровно у одной обложки: у той, что сейчас полетит в шапку игры.
    for (const frame of document.querySelectorAll<HTMLElement>('.capsule'))
      frame.style.viewTransitionName = '';
    const frame = element.querySelector<HTMLElement>('.capsule');
    if (frame !== null) frame.style.viewTransitionName = GAME_ART_TRANSITION;
    void updateSettings({ onboarding: { lastGameId: gameId } }).catch(() => undefined);
    openGame(gameId);
  };

  // При возврате из игры экран появляется переходом, каскад только мешал бы обложке.
  const cascade = returningFrom === null;
  const rise = cascade ? 'rise-in' : undefined;
  const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

  return (
    <div
      className="flex h-full flex-col overflow-y-auto"
      onPointerLeave={() => sceneStore.set(null)}
    >
      <div className="flex flex-1 flex-col items-center justify-center px-8 pt-10 pb-6">
        <header className="mb-10 flex w-full flex-col items-center text-center">
          <h1 className={cx(rise, 'text-display font-bold tracking-tight text-fg')}>
            {t.hub.title}
          </h1>
          <p className={cx(rise, 'mt-3 text-body-lg font-medium text-fg-3')} style={delay(60)}>
            {t.hub.subtitle}
            <br />
            {t.hub.subtitleHint}
          </p>
          <label
            style={delay(120)}
            className={cx(
              rise,
              'mat-field mt-7 flex h-12 w-full max-w-[460px] items-center gap-3 rounded-[14px] px-4',
            )}
          >
            <Search size={18} strokeWidth={1.75} className="flex-none text-fg-3" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query !== '') {
                  event.stopPropagation();
                  setQuery('');
                }
              }}
              placeholder={t.hub.search}
              aria-label={t.hub.search}
              className="min-w-0 flex-1 bg-transparent text-body-lg text-fg outline-none placeholder:text-fg-4"
            />
            {query !== '' && (
              <button
                type="button"
                aria-label={t.common.close}
                className="grid size-6 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/10 hover:text-fg"
                onClick={() => setQuery('')}
              >
                <X {...ICON_SM} />
              </button>
            )}
          </label>
        </header>

        {visible.length === 0 ? (
          <p className="rise-in flex h-[min(340px,45vh)] items-center text-body-lg text-fg-3">
            {t.hub.notFound}
          </p>
        ) : (
          <ul
            className="flex flex-wrap items-start justify-center gap-7"
            {...lessonAnchor('hub.games')}
          >
            {visible.map((game, index) => (
              <GameCapsule
                key={game.descriptor.id}
                game={game}
                index={index}
                last={settings.onboarding.lastGameId === game.descriptor.id}
                morph={returningFrom === game.descriptor.id}
                cascade={cascade}
                onOpen={(element) => open(game.descriptor.id, element)}
              />
            ))}
            {search === '' && (
              <li
                className={cx(cascade && 'cascade')}
                style={{ '--i': games.length + 2, '--step': '80ms' } as CSSProperties}
              >
                <Tooltip label={t.hub.moreSoonHint}>
                  <div className={cx('flex flex-col', CAPSULE_WIDTH)} tabIndex={0}>
                    <div className="mat-well grid aspect-[2/3] w-full place-items-center rounded-card text-fg-4">
                      <span className="flex flex-col items-center gap-3">
                        <span className="squircle mat-raised size-12">
                          <Plus size={22} strokeWidth={1.5} />
                        </span>
                        <span className="caps">{t.common.soon}</span>
                      </span>
                    </div>
                    <span className="mt-3.5 block px-0.5 text-body-lg font-semibold text-fg-4">
                      {t.hub.moreSoon}
                    </span>
                  </div>
                </Tooltip>
              </li>
            )}
          </ul>
        )}
      </div>

      <footer className="flex flex-none items-center justify-between px-6 py-4 text-caption text-fg-4">
        <span>© 2026 ANICKON</span>
        <div className="flex gap-2">
          {SOCIAL.map((link) => (
            <Tooltip key={link.label} label={link.label} side="top">
              <button
                type="button"
                aria-label={link.label}
                className="grid size-9 place-items-center rounded-full border border-line bg-white/4 text-fg-3 transition-[color,box-shadow,transform,border-color] duration-300 hover:scale-110 hover:border-line-strong hover:text-fg hover:shadow-[0_0_20px_rgb(var(--glow)/0.35)] active:scale-95"
                style={{ '--glow': link.glow } as CSSProperties}
                onClick={() => void call('app:openExternal', { url: link.url })}
              >
                <link.icon size={16} />
              </button>
            </Tooltip>
          ))}
        </div>
        <span>{version === null ? 'ULTIMA' : `ULTIMA ${version}`}</span>
      </footer>
    </div>
  );
}
