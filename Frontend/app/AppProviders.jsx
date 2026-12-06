import { DesignStrings, LayerProvider } from '@design'
import { GameProvider } from '@games/GameProvider.jsx'
import { gameLocales } from '@games/registry.js'
import { useLocale } from '@locales/LocaleContext.js'
import { LocaleProvider } from '@locales/LocaleProvider.jsx'
import { useSettings } from '@platform/settings/SettingsContext.js'
import { SettingsProvider } from '@platform/settings/SettingsProvider.jsx'
import { NotificationsProvider } from '@shared/notifications/NotificationsProvider.jsx'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import { AppErrorScreen } from './errors/AppErrorScreen.jsx'
import { NavigationProvider } from './navigation/NavigationProvider.jsx'

function LocalizedProviders({ children }) {
  const { settings } = useSettings()
  return (
    <LocaleProvider language={settings.general.appLanguage} gameLocales={gameLocales}>
      <DesignStringsBridge>{children}</DesignStringsBridge>
    </LocaleProvider>
  )
}

/** Labels of the design primitives come from the current dictionary. */
function DesignStringsBridge({ children }) {
  const { t } = useLocale()
  return <DesignStrings value={t.design}>{children}</DesignStrings>
}

/** Settings → Locale → (error boundary) → Layers → Games → Notifications → Navigation. */
export function AppProviders({ children }) {
  return (
    <SettingsProvider>
      <LocalizedProviders>
        <ErrorBoundary fallback={AppErrorScreen}>
          <LayerProvider>
            <GameProvider>
              <NotificationsProvider>
                <NavigationProvider>{children}</NavigationProvider>
              </NotificationsProvider>
            </GameProvider>
          </LayerProvider>
        </ErrorBoundary>
      </LocalizedProviders>
    </SettingsProvider>
  )
}
