// Настройки — парящее окно с разделами слева. Изменения применяются сразу, без кнопки
// «Сохранить» (в 1.x черновик настроек расходился с сохранённым — UI-13).
import {
  Cloud,
  CloudDownload,
  Cpu,
  Info,
  Palette,
  Settings as SettingsIcon,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { closeSettings, setSettingsPage, useUi, type SettingsPage } from '../../app/ui';
import { cx, ICON } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { withSectionTransition } from '../../design/motion/viewTransition';
import { useT } from '../../locales/i18n';
import { AboutPage } from './AboutPage';
import { AccountPage } from './AccountPage';
import { AiPage } from './AiPage';
import { AppearancePage } from './AppearancePage';
import { CloudPage } from './CloudPage';
import { GeneralPage } from './GeneralPage';
import { UpdatesPage } from './UpdatesPage';
import { lessonAnchor } from '../lessons/anchors';

const PAGES: { id: SettingsPage; icon: ReactNode }[] = [
  { id: 'general', icon: <SlidersHorizontal {...ICON} /> },
  { id: 'appearance', icon: <Palette {...ICON} /> },
  { id: 'cloud', icon: <Cloud {...ICON} /> },
  { id: 'ai', icon: <Cpu {...ICON} /> },
  { id: 'account', icon: <UserRound {...ICON} /> },
  { id: 'updates', icon: <CloudDownload {...ICON} /> },
  { id: 'about', icon: <Info {...ICON} /> },
];

export function SettingsWindow() {
  const t = useT();
  const { open, page, origin } = useUi((state) => state.settings);
  const paneRef = useRef<HTMLDivElement>(null);

  // Новый раздел начинается сверху.
  useLayoutEffect(() => {
    if (paneRef.current !== null) paneRef.current.scrollTop = 0;
  }, [page]);

  return (
    <FloatingWindow
      open={open}
      onClose={closeSettings}
      origin={origin}
      size="xl"
      height="tall"
      icon={<SettingsIcon size={20} strokeWidth={1.6} />}
      title={t.settings.title}
      bodyClassName="flex min-h-0"
      bodyScroll={false}
    >
      <nav
        className="w-52 flex-none space-y-0.5 overflow-y-auto border-r border-line-subtle p-3"
        aria-label={t.settings.title}
      >
        {PAGES.map((item) => {
          const active = item.id === page;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              {...(item.id === 'ai' || item.id === 'cloud'
                ? lessonAnchor(`settings.nav.${item.id}`)
                : {})}
              onClick={() => {
                if (item.id !== page)
                  withSectionTransition(paneRef.current, () => setSettingsPage(item.id));
              }}
              className={cx(
                'relative flex h-9 w-full items-center gap-3 rounded-control px-3 text-body transition-colors duration-150',
                active ? 'bg-white/8 text-fg' : 'text-fg-3 hover:bg-white/5 hover:text-fg-2',
              )}
            >
              <span
                aria-hidden
                className={cx(
                  'absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-white transition-[opacity,transform] duration-300 ease-spring',
                  active
                    ? 'scale-y-100 opacity-100 shadow-[0_0_8px_rgb(255_255_255/0.5)]'
                    : 'scale-y-0 opacity-0',
                )}
              />
              {item.icon}
              {t.settings.nav[item.id]}
            </button>
          );
        })}
      </nav>
      {/* Прокрутка — неподвижная, анимируется только раздел внутри неё (в пределах
          отступа снизу): иначе сдвиг появления на полсекунды давал полосу прокрутки.
          Место под полосу зарезервировано, чтобы длинный раздел не сужал содержимое.
          Разделы сменяются переходом раздела (снимок экрана): у содержимого только
          сдвиг, opacity отрезала бы размытие матовых строк до конца анимации. */}
      <div
        ref={paneRef}
        className="min-w-0 flex-1 overflow-y-auto px-7 py-6 [scrollbar-gutter:stable]"
      >
        <div key={page} className="settle-in" style={{ animationDuration: '420ms' }}>
          <h3 className="mb-5 text-heading font-semibold text-fg">{t.settings.nav[page]}</h3>
          {page === 'general' && <GeneralPage />}
          {page === 'appearance' && <AppearancePage />}
          {page === 'cloud' && <CloudPage />}
          {page === 'ai' && <AiPage />}
          {page === 'account' && <AccountPage />}
          {page === 'about' && <AboutPage />}
          {page === 'updates' && <UpdatesPage />}
        </div>
      </div>
    </FloatingWindow>
  );
}
