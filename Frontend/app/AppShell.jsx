import { useCallback, useEffect } from 'react'
import { useLayers } from '@design'
import { useGames } from '@games/GameContext.js'
import { useLocale } from '@locales/LocaleContext.js'
import { errorCode } from '@platform/errors.js'
import { useNotify } from '@shared/notifications/NotificationsContext.js'
import { RightDock } from './dock/RightDock.jsx'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import { PanelError } from './errors/PanelError.jsx'
import { useNavigation } from './navigation/NavigationContext.js'
import { resolveRoute } from './navigation/navigationReducer.js'
import { OverlayHost } from './overlays/OverlayHost.jsx'
import { RouteView } from './RouteView.jsx'
import { Sidebar } from './sidebar/Sidebar.jsx'
import { TitleBar } from './titlebar/TitleBar.jsx'
import { ToastStack } from './toasts/ToastStack.jsx'

/** Applies the game palette: <html data-game="…"> (tokens.css). */
function useGameAccent(accent) {
  useEffect(() => {
    document.documentElement.dataset.game = accent ?? 'ultima'
  }, [accent])
}

/** Dropping a file outside a drop area must not navigate the window to it. */
function usePreventFileNavigation() {
  useEffect(() => {
    const prevent = (event) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])
}

/** TitleBar | Sidebar | route | RightDock, plus overlays and toasts outside the inert root. */
export function AppShell() {
  const { rootRef } = useLayers()
  const { activeGame, selectGame } = useGames()
  const { route: requested, navigate } = useNavigation()
  const { t } = useLocale()
  const notify = useNotify()
  const route = resolveRoute(requested, activeGame)

  useGameAccent(activeGame?.plugin.accent)
  usePreventFileNavigation()

  const onSelectGame = useCallback(
    (id) => {
      navigate('projects')
      selectGame(id).catch((error) =>
        notify({ tone: 'danger', title: t.settings.saveFailed, description: t.errors[errorCode(error)] }),
      )
    },
    [navigate, selectGame, notify, t],
  )

  return (
    <>
      <div ref={rootRef} className="flex h-full flex-col">
        <TitleBar route={route} />
        <div className="flex min-h-0 flex-1">
          <Sidebar route={route} onSelectGame={onSelectGame} />
          <main className="content-container flex min-w-0 flex-1">
            <div className="min-w-[420px] flex-1">
              <ErrorBoundary fallback={PanelError} resetKey={`${route}:${activeGame?.id}`}>
                <RouteView route={route} onSelectGame={onSelectGame} />
              </ErrorBoundary>
            </div>
            {route === 'projects' && activeGame && <RightDock game={activeGame} page="projects" />}
          </main>
        </div>
      </div>
      <OverlayHost />
      <ToastStack />
    </>
  )
}
