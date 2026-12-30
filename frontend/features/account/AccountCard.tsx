// Карточка аккаунта: аватар, имя, уровень и последняя проверка; вход и выход. Одна и та же в
// профиле (заголовок окна) и в настройках «Аккаунт».
import { Boxes, LogOut, RefreshCw, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import type { AccountStatus, Tier } from '@shared/account';
import { toastError } from '../../app/toasts';
import { cx, ICON, ICON_SM, ICON_XS } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Badge } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Spinner } from '../../design/primitives/Spinner';
import { useLocale } from '../../locales/i18n';
import { DiscordIcon } from '../../shared/icons';
import { relativeTime } from '../../shared/format';
import { cancelSignIn, refreshAccount, signOut, useAccount } from './account-store';
import { SignInWaiting } from './SignInWaiting';
import { useSignIn } from './use-sign-in';

const TIER_TONE: Readonly<Record<Tier, 'neutral' | 'info' | 'success'>> = {
  guest: 'neutral',
  participant: 'info',
  developer: 'success',
};

export function AccountAvatar(props: { status: AccountStatus; size: number; className?: string }) {
  const avatar = props.status.user?.avatar ?? null;
  return avatar === null ? (
    <span
      className={cx(
        'grid flex-none place-items-center rounded-full bg-surface-4 text-fg-3',
        props.className,
      )}
      style={{ width: props.size, height: props.size }}
    >
      <UserRound size={Math.round(props.size * 0.55)} strokeWidth={1.75} />
    </span>
  ) : (
    <img
      src={avatar}
      alt=""
      draggable={false}
      className={cx('flex-none rounded-full object-cover', props.className)}
      style={{ width: props.size, height: props.size }}
    />
  );
}

export function TierBadge({ tier }: { tier: Tier }) {
  const { t } = useLocale();
  return <Badge tone={TIER_TONE[tier]}>{t.account.tiers[tier]}</Badge>;
}

/** Что под карточкой: проверено когда, нет связи или «войдите». */
function statusLine(
  status: AccountStatus,
  t: ReturnType<typeof useLocale>['t'],
  language: ReturnType<typeof useLocale>['language'],
): string {
  const account = t.account;
  if (status.user === null) return account.guestHint;
  if (status.offline && status.tier === 'guest') return account.offlineExpired;
  if (status.offline) return account.offline;
  return status.verifiedAt === null
    ? ''
    : account.verified(relativeTime(status.verifiedAt, language));
}

export function AccountCard(props: { onSignedIn?: () => void; compact?: boolean }) {
  const { t, language } = useLocale();
  const account = t.account;
  const status = useAccount((state) => state);
  const start = useSignIn();
  const [checking, setChecking] = useState(false);
  const signedIn = status.user !== null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <AccountAvatar status={status} size={props.compact === true ? 44 : 52} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-body-lg font-semibold text-fg">
              {status.user?.name ?? t.titlebar.guest}
            </p>
            {/* У гостя имя и есть уровень: значок повторял бы его. */}
            {status.user !== null && (
              <span className="flex-none">
                <TierBadge tier={status.tier} />
              </span>
            )}
          </div>
          {status.user !== null && (
            <p className="mt-0.5 truncate text-caption text-fg-3">
              {account.handle(status.user.username)}
            </p>
          )}
        </div>
        {signedIn && (
          <IconButton
            size="sm"
            label={account.refresh}
            icon={<RefreshCw {...ICON_SM} />}
            loading={checking}
            onClick={() => {
              setChecking(true);
              void refreshAccount()
                .catch((error: unknown) => toastError(error, t))
                .finally(() => setChecking(false));
            }}
          />
        )}
      </div>
      <p className={cx('text-label', status.offline ? 'text-warning' : 'text-fg-3')}>
        {statusLine(status, t, language)}
      </p>
      {/* Роль «Автор сборок»: уровень не меняет, но открывает авто-перевод сборок — видно, что
          программа её подхватила. Разработчику это доступно и так. */}
      {signedIn && status.modpacks && status.tier === 'participant' && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-fg-2">
          <Badge tone="warning" icon={<Boxes {...ICON_XS} />}>
            {account.modpackRole}
          </Badge>
          {/* В узком окне профиля текст уходит под значок, а не обрезается. */}
          <span>{account.modpackRoleText}</span>
        </div>
      )}
      {status.pending ? (
        <div className="flex items-center gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-2 text-label text-fg-2">
            <Spinner size={16} />
            <span className="min-w-0">
              <SignInWaiting cancel={false} />
            </span>
          </span>
          <Button
            size="sm"
            variant="secondary"
            icon={<X {...ICON_SM} />}
            onClick={() => void cancelSignIn()}
          >
            {account.cancel}
          </Button>
        </div>
      ) : signedIn ? (
        <Button
          variant="secondary"
          className="w-full"
          icon={<LogOut {...ICON} />}
          onClick={() => void signOut().catch((error: unknown) => toastError(error, t))}
        >
          {account.signOut}
        </Button>
      ) : (
        <Button
          variant="solid"
          tone="discord"
          className="w-full"
          icon={<DiscordIcon size={18} />}
          onClick={() => start(props.onSignedIn)}
        >
          {account.signIn}
        </Button>
      )}
    </div>
  );
}
