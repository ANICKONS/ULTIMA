// Приветствие — показывается один раз, после соглашения: вход через Discord или гостевой
// режим, плюс выбор стиля оформления, чтобы сразу увидеть обе темы.
import { BookOpenText, Boxes, Languages, Sparkles, UserRound } from 'lucide-react';
import type { CSSProperties } from 'react';
import { updateSettings, useSettings } from '../../app/settings';
import { Logo } from '../../app/shell/Logo';
import { toastError } from '../../app/toasts';
import { ICON, ICON_SM } from '../../design/cx';
import { withViewTransition } from '../../design/motion/viewTransition';
import { Button } from '../../design/primitives/Button';
import { Segmented } from '../../design/primitives/Controls';
import { useT } from '../../locales/i18n';
import { DiscordIcon } from '../../shared/icons';
import { useAccount } from '../account/account-store';
import { SignInWaiting } from '../account/SignInWaiting';
import { useSignIn } from '../account/use-sign-in';

export function WelcomeScreen() {
  const t = useT();
  const settings = useSettings();
  const signIn = useSignIn();
  const pending = useAccount((state) => state.pending);

  const finish = () => {
    withViewTransition(() => {
      updateSettings({ onboarding: { welcomeCompleted: true } }).catch((error: unknown) =>
        toastError(error, t),
      );
    });
  };

  // У каждой возможности свой оттенок значка: пилюли живее, а дела различаются с одного взгляда.
  const features = [
    { icon: <Languages {...ICON_SM} />, label: t.welcome.features.mods, tone: '--info' },
    { icon: <Sparkles {...ICON_SM} />, label: t.welcome.features.ai, tone: '--ai' },
    {
      icon: <BookOpenText {...ICON_SM} />,
      label: t.welcome.features.dictionary,
      tone: '--success',
    },
    { icon: <Boxes {...ICON_SM} />, label: t.welcome.features.modpacks, tone: '--warning' },
  ];

  return (
    <div className="relative grid h-full place-items-center overflow-y-auto px-6 py-10">
      <div className="flex w-full max-w-[460px] flex-col items-center text-center">
        <div className="rise-in" style={{ '--delay': '40ms' } as CSSProperties}>
          <Logo size={96} glow />
        </div>
        <h1
          className="rise-in mt-5 bg-gradient-to-b from-white via-fg-2 to-fg-4 bg-clip-text text-hero font-bold tracking-tight text-transparent"
          style={{ '--delay': '90ms' } as CSSProperties}
        >
          ULTIMA
        </h1>
        <p
          className="rise-in mt-3 max-w-sm text-body-lg text-fg-2"
          style={{ '--delay': '140ms' } as CSSProperties}
        >
          {t.welcome.tagline}
        </p>

        <div
          className="rise-in mt-14 flex w-[680px] max-w-[calc(100vw-48px)] flex-wrap justify-center gap-2"
          style={{ '--delay': '190ms' } as CSSProperties}
        >
          {features.map((feature, index) => (
            <span
              key={feature.label}
              className="welcome-chip mat-frost cascade"
              style={
                {
                  '--i': index + 4,
                  '--step': '60ms',
                  '--tone': `var(${feature.tone})`,
                } as CSSProperties
              }
            >
              {feature.icon}
              {feature.label}
            </span>
          ))}
        </div>

        <div
          className="rise-in mat-plate mt-8 w-full p-5"
          style={{ '--delay': '260ms' } as CSSProperties}
        >
          <Button
            variant="solid"
            tone="discord"
            size="xl"
            className="w-full"
            icon={<DiscordIcon size={20} />}
            loading={pending}
            onClick={() => signIn(finish)}
          >
            {t.welcome.discord}
          </Button>
          {pending ? (
            <p className="mt-2.5 text-label text-fg-2">
              <SignInWaiting />
            </p>
          ) : (
            <p className="mt-2.5 text-label text-fg-3">{t.welcome.discordHint}</p>
          )}

          <div className="my-4 flex items-center gap-3 text-caption text-fg-4">
            <span className="h-px flex-1 bg-line-subtle" />
            {t.welcome.or}
            <span className="h-px flex-1 bg-line-subtle" />
          </div>

          <Button
            variant="secondary"
            size="lg"
            className="w-full"
            icon={<UserRound {...ICON} />}
            onClick={finish}
          >
            {t.welcome.guest}
          </Button>
          <p className="mt-2.5 text-caption text-fg-4">{t.welcome.guestHint}</p>
        </div>

        <div
          className="rise-in mt-8 flex items-center gap-3"
          style={{ '--delay': '340ms' } as CSSProperties}
        >
          <span className="caps text-fg-4">{t.welcome.style}</span>
          <Segmented
            label={t.welcome.style}
            value={settings.appearance.theme}
            onChange={(theme) =>
              void updateSettings({ appearance: { theme } }).catch((error: unknown) =>
                toastError(error, t),
              )
            }
            options={[
              { value: 'minimal', label: t.settings.themes.minimal },
              { value: 'glass', label: t.settings.themes.glass },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
