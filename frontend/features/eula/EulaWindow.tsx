// Лицензионное соглашение при первом запуске: парящее окно, закрыть нельзя.
// Галочка доступна после прокрутки до конца; выбранный язык соглашения становится языком
// интерфейса (как в 1.x).
import { ArrowDown, Check, ScrollText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { EULA_VERSION, type UiLanguage } from '@shared/settings';
import { updateSettings } from '../../app/settings';
import { toastError } from '../../app/toasts';
import { cx, ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Button } from '../../design/primitives/Button';
import { Segmented } from '../../design/primitives/Controls';
import { messagesFor, useLocale } from '../../locales/i18n';
import { Flag } from '../../shared/flags';
import { getEulaText } from './eula-text';

export function EulaWindow({ open }: { open: boolean }) {
  const { language } = useLocale();
  const [lang, setLang] = useState<UiLanguage>(language);
  const [readToEnd, setReadToEnd] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const text = getEulaText(lang);
  const t = messagesFor(lang);

  const checkEnd = () => {
    const element = scrollRef.current;
    if (element === null || element.clientHeight === 0) return;
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 24) setReadToEnd(true);
  };

  // Проверка после раскладки: текст может целиком поместиться на большом экране.
  useEffect(() => {
    const element = scrollRef.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => {
      if (
        element.clientHeight > 0 &&
        element.scrollTop + element.clientHeight >= element.scrollHeight - 24
      ) {
        setReadToEnd(true);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [lang]);

  const accept = async () => {
    setBusy(true);
    try {
      await updateSettings({
        general: { language: lang },
        onboarding: { eulaAcceptedVersion: EULA_VERSION },
      });
    } catch (error) {
      toastError(error, t);
      setBusy(false);
    }
  };

  return (
    <FloatingWindow
      open={open}
      onClose={() => undefined}
      dismissible={false}
      size="lg"
      height="tall"
      icon={<ScrollText size={20} strokeWidth={1.6} />}
      title={text.title}
      subtitle={text.subtitle}
      headerExtra={
        <Segmented
          label={t.eula.language}
          value={lang}
          onChange={setLang}
          options={[
            {
              value: 'ru',
              icon: <Flag code="ru" />,
              label: <span className="sr-only">Русский</span>,
            },
            {
              value: 'en',
              icon: <Flag code="en" />,
              label: <span className="sr-only">English</span>,
            },
          ]}
        />
      }
      bodyClassName="relative flex min-h-0 flex-col"
      footer={
        <>
          <button
            type="button"
            role="checkbox"
            aria-checked={accepted}
            disabled={!readToEnd}
            onClick={() => setAccepted((value) => !value)}
            className="group mr-auto flex min-w-0 items-center gap-3 text-left text-body text-fg-2 disabled:text-fg-4"
          >
            <span
              className={cx(
                'grid size-5 flex-none place-items-center rounded-md border transition-[background-color,border-color] duration-200',
                accepted
                  ? 'border-success/60 bg-success/80 text-black'
                  : 'border-line-strong bg-white/5',
              )}
            >
              <Check
                size={13}
                strokeWidth={3}
                className={cx(
                  'transition-[transform,opacity] duration-300 ease-spring',
                  accepted ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
                )}
              />
            </span>
            <span className="min-w-0">
              <span className="block">{text.accept}</span>
              <span className="block text-caption text-fg-4">
                {readToEnd ? text.declineHint : text.acceptHintLocked}
              </span>
            </span>
          </button>
          <Button
            variant="primary"
            size="lg"
            disabled={!accepted}
            loading={busy}
            onClick={() => void accept()}
          >
            {text.continue}
          </Button>
        </>
      }
    >
      <div
        ref={scrollRef}
        onScroll={checkEnd}
        className="min-h-0 flex-1 overflow-y-auto px-6 py-5 select-text"
      >
        <p className="mb-5 text-body text-fg-2">{text.intro}</p>
        <div className="space-y-4">
          {text.sections.map((section) => (
            <section key={section.heading} className="mat-plate rounded-plate px-5 py-4">
              <h3 className="mb-1.5 text-body font-semibold text-fg">{section.heading}</h3>
              <p className="text-body whitespace-pre-line text-fg-3">{section.body}</p>
            </section>
          ))}
        </div>
      </div>
      <div
        className={cx(
          'pointer-events-none absolute inset-x-0 bottom-0 flex h-20 items-end justify-center bg-gradient-to-t from-surface-1 to-transparent pb-3 transition-opacity duration-300 glass:from-[rgb(var(--glass))]',
          readToEnd && 'opacity-0',
        )}
      >
        <Button
          size="sm"
          variant="frost"
          className="pointer-events-auto"
          icon={<ArrowDown {...ICON_SM} />}
          onClick={() =>
            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
          }
        >
          {t.eula.toEnd}
        </Button>
      </div>
    </FloatingWindow>
  );
}
