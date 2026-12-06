import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useLocale } from '@locales/LocaleContext.js'
import { errorCode } from '@platform/errors.js'
import { useNotify } from '@shared/notifications/NotificationsContext.js'
import { getHealth } from './health.js'
import * as store from './integrationStore.js'

/**
 * Integration state of one game; loads it on first use.
 * @param {string | null} gameId
 * @returns {import('./integrationStore.js').IntegrationEntry}
 */
export function useIntegration(gameId) {
  const getSnapshot = useCallback(() => store.getEntry(gameId), [gameId])
  const entry = useSyncExternalStore(store.subscribe, getSnapshot)
  useEffect(() => {
    if (gameId) store.ensureLoaded(gameId)
  }, [gameId])
  return entry
}

/**
 * Aggregated health of one game integration and its localized label.
 * @param {string | null} gameId
 */
export function useHealth(gameId) {
  const { t } = useLocale()
  const health = getHealth(useIntegration(gameId))
  return { health, label: t.health[health] }
}

/**
 * Store actions for one game, with result and error toasts.
 * @param {string} gameId
 */
export function useIntegrationActions(gameId) {
  const notify = useNotify()
  const { t, format } = useLocale()

  return useMemo(() => {
    const texts = t.integration
    const showError = (title) => (error) => {
      const code = errorCode(error)
      if (code !== 'ABORTED') notify({ tone: 'danger', title, description: t.errors[code] })
    }
    const statusAction = (call) => () => call(gameId).catch(showError(texts.actionFailed))

    return {
      refresh: () => store.refresh(gameId).catch(() => {}),
      pickGamePath: statusAction(store.pickGamePath),
      clearGamePath: statusAction(store.clearGamePath),
      pickModOrganizer: statusAction(store.pickModOrganizer),
      detectGamePath: () =>
        store.detectGamePath(gameId).catch((error) => {
          if (errorCode(error) !== 'NOT_FOUND') return showError(texts.actionFailed)(error)
          notify({ tone: 'warning', title: texts.gamePath.notFound, description: texts.gamePath.notFoundHint })
        }),
      installTool: (tool) =>
        store.installTool(gameId, tool.id).then(
          () => notify({ tone: 'success', title: format(texts.tools.installed, { name: tool.name }) }),
          (error) =>
            errorCode(error) === 'ABORTED'
              ? notify({ tone: 'info', title: format(texts.tools.cancelled, { name: tool.name }) })
              : showError(format(texts.tools.failed, { name: tool.name }))(error),
        ),
      cancelTool: (tool) => store.cancelTool(gameId, tool.id).catch(showError(texts.actionFailed)),
      removeTool: (tool) =>
        store.removeTool(gameId, tool.id).then(
          () => notify({ tone: 'success', title: format(texts.tools.removed, { name: tool.name }) }),
          showError(texts.actionFailed),
        ),
    }
  }, [gameId, notify, t, format])
}
