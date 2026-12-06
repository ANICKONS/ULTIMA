import { useCallback } from 'react'
import { useLocale } from '@locales/LocaleContext.js'
import { useNotify } from '@shared/notifications/NotificationsContext.js'

/** Toast for project actions whose IPC channels are not ported yet (project:* beyond list). */
export function useNotPorted() {
  const notify = useNotify()
  const { t } = useLocale()
  return useCallback(
    () => notify({ tone: 'info', title: t.notPorted.title, description: t.notPorted.description }),
    [notify, t],
  )
}
