// Кнопка профиля в заголовке окна: аватар и имя (или «Гость»), по нажатию — карточка
// аккаунта с входом через Discord или выходом.
import { Settings } from 'lucide-react';
import { useRef, useState } from 'react';
import { AccountAvatar, AccountCard } from '../../features/account/AccountCard';
import { useAccount } from '../../features/account/account-store';
import { lessonAnchor } from '../../features/lessons/anchors';
import { ICON_SM } from '../../design/cx';
import { Popover } from '../../design/layers/Popover';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useT } from '../../locales/i18n';
import { openSettings } from '../ui';

export function ProfileButton() {
  const t = useT();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const status = useAccount((state) => state);
  return (
    <>
      <Tooltip label={t.titlebar.profile}>
        <button
          ref={anchor}
          type="button"
          aria-label={t.titlebar.profile}
          aria-expanded={open}
          className="flex h-7 max-w-52 items-center gap-2 rounded-full border border-line bg-white/5 pr-3 pl-0.5 text-label text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          onClick={() => setOpen((value) => !value)}
          {...lessonAnchor('titlebar.profile')}
        >
          <AccountAvatar status={status} size={24} />
          <span className="truncate">{status.user?.name ?? t.titlebar.guest}</span>
        </button>
      </Tooltip>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={320}>
        <div className="p-4">
          <AccountCard compact />
        </div>
        <div className="mx-4 h-px bg-line-subtle" />
        <div className="p-2">
          <button
            type="button"
            className="flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-label text-fg-2 transition-colors hover:bg-white/5 hover:text-fg"
            onClick={(event) => {
              setOpen(false);
              openSettings('account', event.currentTarget);
            }}
          >
            <Settings {...ICON_SM} />
            {t.account.settings}
          </button>
        </div>
      </Popover>
    </>
  );
}
