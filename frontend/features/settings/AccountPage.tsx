// «Аккаунт»: вход через Discord, локальное имя (автор перевода), уровень и что он даёт; у
// разработчика — DevTools.
// «Разработчик» — скрытый уровень (решение владельца): в списке его видит только сам
// разработчик, остальным — «Гость» и «Участник».
import { Bug, Check, Crown, PenLine, Sparkles, UserRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Tier } from '@shared/account';
import { updateSettings, useSettings } from '../../app/settings';
import { toastError } from '../../app/toasts';
import { ICON, ICON_SM, toneClass, type Tone } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { call } from '../../platform/ipc';
import { AccountCard } from '../account/AccountCard';
import { useAccount } from '../account/account-store';
import { SettingRow } from './SettingRow';

const TIERS: { tier: Tier; icon: ReactNode; tone: Tone }[] = [
  { tier: 'guest', icon: <UserRound {...ICON} />, tone: 'neutral' },
  { tier: 'participant', icon: <Sparkles {...ICON} />, tone: 'info' },
  { tier: 'developer', icon: <Crown {...ICON} />, tone: 'success' },
];

export function AccountPage() {
  const t = useT();
  const account = t.account;
  const tier = useAccount((state) => state.tier);
  const author = useSettings().translation.author;
  return (
    <div className="space-y-6">
      <section className="mat-plate rounded-plate p-5">
        <AccountCard />
      </section>

      {/* Имя сменилось извне (вход через Discord, первый проект) — поле пересоздаётся. */}
      <LocalNameRow key={author} saved={author} />

      <section>
        <h4 className="mb-3 text-overline font-semibold text-fg-2 uppercase">{account.levels}</h4>
        <ul className="space-y-2">
          {TIERS.filter((item) => item.tier !== 'developer' || tier === 'developer').map((item) => {
            const current = item.tier === tier;
            return (
              <li
                key={item.tier}
                className={`level-row ${toneClass(item.tone)}`}
                data-current={current || undefined}
                aria-current={current || undefined}
              >
                <span className="level-icon">{item.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-fg">
                    {account.tiers[item.tier]}
                  </span>
                  <span className="block text-label text-fg-3">{account.tierHints[item.tier]}</span>
                </span>
                {current && (
                  <span className="level-current">
                    <Check {...ICON_SM} />
                    {account.yours}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {tier === 'developer' && (
        <SettingRow icon={<Bug {...ICON} />} title={account.devTools} hint={account.devToolsHint}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              void call('window:devTools', {}).catch((error: unknown) => toastError(error, t))
            }
          >
            {account.devToolsOpen}
          </Button>
        </SettingRow>
      )}
    </div>
  );
}

/**
 * Локальное имя, как в 1.x: подставляется автором перевода в новых проектах. Сохраняется по
 * Enter или при уходе из поля; пустое — автора по умолчанию нет.
 */
function LocalNameRow(props: { saved: string }) {
  const t = useT();
  const account = t.account;
  const [value, setValue] = useState(props.saved);
  const save = () => {
    const name = value.trim();
    if (name === props.saved) {
      setValue(name);
      return;
    }
    void updateSettings({ translation: { author: name } }).catch((error: unknown) =>
      toastError(error, t),
    );
  };
  return (
    <SettingRow icon={<PenLine {...ICON} />} title={account.localName} hint={account.localNameHint}>
      <input
        value={value}
        maxLength={200}
        spellCheck={false}
        placeholder={account.localNamePlaceholder}
        onChange={(event) => setValue(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        aria-label={account.localName}
        className="mat-field h-9 w-56 px-3 text-body outline-none placeholder:text-fg-4"
      />
    </SettingRow>
  );
}
