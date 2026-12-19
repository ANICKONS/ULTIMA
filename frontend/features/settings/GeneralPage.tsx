import { Globe, GraduationCap } from 'lucide-react';
import { updateSettings, useSettings } from '../../app/settings';
import { toastError } from '../../app/toasts';
import { ICON } from '../../design/cx';
import { Segmented, Switch } from '../../design/primitives/Controls';
import { useT } from '../../locales/i18n';
import { SettingRow } from './SettingRow';

export function GeneralPage() {
  const t = useT();
  const settings = useSettings();
  const fail = (error: unknown) => toastError(error, t);

  return (
    <div className="space-y-2.5">
      <SettingRow
        icon={<Globe {...ICON} />}
        title={t.settings.language}
        hint={t.settings.languageHint}
      >
        <Segmented
          label={t.settings.language}
          value={settings.general.language}
          onChange={(language) => void updateSettings({ general: { language } }).catch(fail)}
          options={[
            { value: 'ru', label: 'Русский' },
            { value: 'en', label: 'English' },
          ]}
        />
      </SettingRow>
      <SettingRow
        icon={<GraduationCap {...ICON} />}
        title={t.settings.tourOffers}
        hint={t.settings.tourOffersHint}
      >
        <Switch
          label={t.settings.tourOffers}
          checked={settings.onboarding.tourOffers}
          onChange={(tourOffers) => void updateSettings({ onboarding: { tourOffers } }).catch(fail)}
        />
      </SettingRow>
    </div>
  );
}
