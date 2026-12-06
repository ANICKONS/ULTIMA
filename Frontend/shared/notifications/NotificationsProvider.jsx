import { useState } from 'react'
import { NotificationsContext } from './NotificationsContext.js'
import { createToastStore } from './toastStore.js'

export function NotificationsProvider({ children }) {
  const [store] = useState(createToastStore)
  return <NotificationsContext value={store}>{children}</NotificationsContext>
}
