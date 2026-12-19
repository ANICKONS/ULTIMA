// «О программе»: версия и среда, поддержка проекта на Boosty (как кнопка в профиле 1.x).
import { ExternalLink, Heart } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CommandOutput } from '@shared/ipc/contract';
import { Logo } from '../../app/shell/Logo';
import { toastError } from '../../app/toasts';
import { ICON, ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { call, isBrowserPreview } from '../../platform/ipc';
import { BoostyIcon } from '../../shared/icons';
import { LINKS } from '../../shared/links';
import { SettingRow } from './SettingRow';

export function AboutPage() {
  const t = useT();
  const about = t.settings.about;
  const [info, setInfo] = useState<CommandOutput<'app:info'> | null>(null);

  useEffect(() => {
    void call('app:info', {})
      .then(setInfo)
      .catch(() => undefined);
  }, []);

  const rows: [string, string][] = [
    [about.version, info?.version ?? '…'],
    [
      about.environment,
      isBrowserPreview()
        ? about.browser
        : `Electron ${info?.electron ?? '…'} · Chromium ${info?.chrome ?? '…'}`,
    ],
  ];

  return (
    <div className="space-y-5">
      <div className="mat-plate flex items-center gap-5 p-5">
        <Logo size={64} glow />
        <div>
          <p className="text-heading font-bold tracking-[0.18em] text-fg">ULTIMA</p>
          <p className="text-body text-fg-3">{about.tagline}</p>
        </div>
      </div>
      <SettingRow
        icon={<Heart {...ICON} className="text-boosty" />}
        title={about.support}
        hint={about.supportHint}
      >
        <Button
          variant="tinted"
          tone="boosty"
          icon={<BoostyIcon size={15} />}
          iconRight={<ExternalLink {...ICON_SM} className="opacity-60" />}
          onClick={() =>
            void call('app:openExternal', { url: LINKS.boosty }).catch((error: unknown) =>
              toastError(error, t),
            )
          }
        >
          Boosty
        </Button>
      </SettingRow>
      <dl className="mat-plate divide-y divide-line-subtle rounded-plate">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-body text-fg-3">{label}</dt>
            <dd className="font-mono text-label text-fg select-text">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-caption text-fg-4">{about.license}</p>
    </div>
  );
}
