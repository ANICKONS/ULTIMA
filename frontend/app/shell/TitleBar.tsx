// Заголовок окна 36 px: знак и крошки слева; «Обновить» (скачанное обновление), профиль,
// Искра (уроки) и настройки справа; кнопки окна.
// Всё, что не кнопка, — область перетаскивания окна.
import { ChevronRight, Settings as SettingsIcon } from 'lucide-react';
import { Fragment, useRef } from 'react';
import { cx, ICON } from '../../design/cx';
import { IconButton } from '../../design/primitives/IconButton';
import { useT } from '../../locales/i18n';
import { useGames } from '../games';
import { useEditorTitle } from '../../features/editor/editor-session';
import { useModpackTitle } from '../../features/modpacks/modpacks-store';
import { lessonAnchor } from '../../features/lessons/anchors';
import { HelpButton } from '../../features/lessons/HelpButton';
import { UpdateButton } from '../../features/updates/UpdateButton';
import { navigate, openGame, useRoute } from '../navigation';
import { openSettings } from '../ui';
import { Logo } from './Logo';
import { ProfileButton } from './ProfileButton';
import { WindowControls } from './WindowControls';

/**
 * Пока открыто парящее окно, содержимое заголовка недоступно (inert), а кнопки окна —
 * доступны: закрыть приложение можно всегда, в том числе чтобы отказаться от соглашения.
 */
export function TitleBar({
  minimal = false,
  inert = false,
}: {
  minimal?: boolean;
  inert?: boolean;
}) {
  const t = useT();
  const route = useRoute();
  const games = useGames();
  const settingsRef = useRef<HTMLButtonElement>(null);
  const editor = useEditorTitle();
  const modpack = useModpackTitle(route.name === 'modpack' ? route : null);

  const crumbs: { label: string; onClick?: () => void; dirty?: boolean }[] = [];
  if (!minimal) {
    crumbs.push({
      label: t.titlebar.hub,
      onClick: route.name === 'hub' ? undefined : () => navigate({ name: 'hub' }),
    });
    if (route.name === 'game') {
      const game = games.find((item) => item.descriptor.id === route.gameId);
      if (game !== undefined) crumbs.push({ label: game.descriptor.name });
      crumbs.push({ label: t.game.sections[route.section] });
    }
    if (route.name === 'modpack') {
      const game = games.find((item) => item.descriptor.id === route.gameId);
      if (game !== undefined) {
        crumbs.push({
          label: game.descriptor.name,
          onClick: () => openGame(route.gameId, 'projects'),
        });
      }
      crumbs.push({
        label: t.game.sections.modpacks,
        onClick: () => openGame(route.gameId, 'modpacks'),
      });
      if (modpack !== null) crumbs.push({ label: modpack });
    }
    if (route.name === 'editor') {
      const game = games.find((item) => item.descriptor.id === route.gameId);
      if (game !== undefined) {
        crumbs.push({
          label: game.descriptor.name,
          onClick: () => openGame(route.gameId, 'projects'),
        });
      }
      if (editor !== null) crumbs.push({ label: editor.name, dirty: editor.dirty });
    }
  }

  return (
    <header className="titlebar app-drag relative z-[var(--z-titlebar)] flex h-[var(--titlebar-h)] flex-none items-center border-b">
      {/* Знак по центру, как в 1.x; крошки слева не заходят под него. */}
      <div
        className="pointer-events-none absolute inset-y-0 left-1/2 flex -translate-x-1/2 items-center gap-2.5"
        aria-hidden
      >
        <Logo size={18} />
        <span className="text-caption font-semibold tracking-[0.24em] text-fg-2">ULTIMA</span>
      </div>
      <div className="flex h-full min-w-0 flex-1 items-center" inert={inert}>
        {crumbs.length > 0 && (
          <nav
            className="flex min-w-0 max-w-[calc(50%-90px)] items-center gap-1 pl-3.5 text-label"
            aria-label="breadcrumbs"
          >
            {crumbs.map((crumb, index) => (
              <Fragment key={`${crumb.label}-${index}`}>
                {index > 0 && <ChevronRight size={12} className="flex-none text-fg-4" />}
                {crumb.onClick === undefined ? (
                  <span
                    className={cx(
                      'truncate',
                      index === crumbs.length - 1 ? 'text-fg-2' : 'text-fg-3',
                    )}
                  >
                    {crumb.label}
                    {crumb.dirty === true && (
                      <span
                        className="ml-1.5 inline-block size-1.5 rounded-full bg-warning align-middle"
                        role="img"
                        aria-label={t.editor.unsaved}
                      />
                    )}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="app-no-drag truncate rounded-sm px-1 text-fg-3 transition-colors hover:text-fg"
                    onClick={crumb.onClick}
                  >
                    {crumb.label}
                  </button>
                )}
              </Fragment>
            ))}
          </nav>
        )}
        <div className="flex-1" />
        {!minimal && (
          <div className="app-no-drag mr-2 flex items-center gap-1">
            <UpdateButton />
            <ProfileButton />
            {/* Искра — между профилем и настройками, отделена от них чертами. */}
            <span className="mx-1 h-4 w-px flex-none bg-white/10" aria-hidden />
            <HelpButton />
            <span className="mx-1 h-4 w-px flex-none bg-white/10" aria-hidden />
            <IconButton
              ref={settingsRef}
              size="sm"
              label={t.titlebar.settings}
              icon={
                <SettingsIcon
                  {...ICON}
                  className="transition-transform duration-500 group-hover:rotate-90"
                />
              }
              className="group"
              onClick={() => openSettings('general', settingsRef.current)}
              {...lessonAnchor('titlebar.settings')}
            />
          </div>
        )}
      </div>
      <div className="h-full border-l border-white/6">
        <WindowControls />
      </div>
    </header>
  );
}
