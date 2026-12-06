import { useId } from 'react'
import { Info } from 'lucide-react'
import { Button, Page, PageBody, PageHeader, SegmentedControl, Toggle } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { isMock } from '@platform/bridge.js'
import { errorCode } from '@platform/errors.js'
import { useSettings } from '@platform/settings/SettingsContext.js'
import { useAppInfo } from '@platform/useAppInfo.js'
import { useNotify } from '@shared/notifications/NotificationsContext.js'
import { SettingRow, SettingsGroup } from './SettingRow.jsx'

/** @param {{ onOpenAbout: () => void }} props */
export function SettingsPage({ onOpenAbout }) {
  const { t } = useLocale()
  const { settings, update } = useSettings()
  const notify = useNotify()
  const { version, info } = useAppInfo()
  const sidebarLabelId = useId()
  const text = t.settings

  const save = (patch) =>
    update(patch).catch((error) =>
      notify({ tone: 'danger', title: text.saveFailed, description: t.errors[errorCode(error)] }),
    )

  const environment = isMock ? text.about.browser : info?.isPackaged ? text.about.packaged : text.about.development

  return (
    <Page>
      <PageHeader width="narrow" title={text.title} description={text.subtitle} />
      <PageBody width="narrow" className="flex flex-col gap-8">
        <SettingsGroup title={text.language.title}>
          <SettingRow label={text.language.label} hint={text.language.hint}>
            <SegmentedControl
              label={text.language.label}
              value={settings.general.appLanguage}
              onChange={(appLanguage) => save({ general: { appLanguage } })}
              options={[
                { value: 'ru', label: t.languages.ru },
                { value: 'en', label: t.languages.en },
              ]}
            />
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup title={text.appearance.title}>
          <SettingRow id={sidebarLabelId} label={text.appearance.sidebar} hint={text.appearance.sidebarHint}>
            <Toggle
              aria-labelledby={sidebarLabelId}
              checked={settings.general.sidebarCollapsed}
              onChange={(sidebarCollapsed) => save({ general: { sidebarCollapsed } })}
            />
          </SettingRow>
        </SettingsGroup>

        <SettingsGroup title={text.about.title}>
          <SettingRow label={text.about.version}>
            <span className="selectable font-mono text-label text-fg-2">{version}</span>
          </SettingRow>
          <SettingRow label={text.about.environment}>
            <span className="text-label text-fg-2">{environment}</span>
          </SettingRow>
          <SettingRow label={t.app.name} hint={t.about.tagline}>
            <Button size="sm" icon={Info} onClick={onOpenAbout}>
              {text.about.open}
            </Button>
          </SettingRow>
        </SettingsGroup>
      </PageBody>
    </Page>
  )
}
