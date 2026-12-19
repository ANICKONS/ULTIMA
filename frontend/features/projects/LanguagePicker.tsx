// Выбор языка перевода: флаг и родное название, список в поповере (как в 1.x).
import { Check, ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import { findLanguage, TARGET_LANGUAGES } from '@shared/languages';
import { cx, ICON_SM } from '../../design/cx';
import { Popover } from '../../design/layers/Popover';
import { Flag } from '../../shared/flags';

export function LanguagePicker(props: {
  value: string;
  onChange: (code: string) => void;
  label: string;
  /** `field` — поле формы во всю ширину, `pill` — компактная кнопка тулбара. */
  variant: 'field' | 'pill';
  /** Классы кнопки: шапка редактора прячет название языка в узком окне (`topbar-label`). */
  className?: string;
  /** Язык сейчас менять нельзя (идёт авто-перевод). */
  disabled?: boolean;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const current = findLanguage(props.value);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={props.label}
        aria-expanded={open}
        title={props.label}
        disabled={props.disabled}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          'flex items-center gap-2.5 text-fg transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50',
          props.variant === 'field'
            ? 'mat-field h-11 w-full px-3.5 text-body font-medium'
            : 'h-9 rounded-full border border-line px-3 text-label font-medium hover:border-line-hover hover:bg-white/5',
          props.className,
        )}
      >
        <Flag code={props.value} />
        <span className="topbar-label min-w-0 flex-1 truncate text-left">
          {current?.nativeName ?? props.value.toUpperCase()}
        </span>
        <ChevronDown
          {...ICON_SM}
          className={cx(
            'flex-none text-fg-3 transition-transform duration-200',
            open && 'rotate-180',
          )}
        />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        width={props.variant === 'field' ? 300 : 232}
        placement={props.variant === 'field' ? 'bottom-start' : 'bottom-end'}
      >
        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {TARGET_LANGUAGES.map((language) => (
            <button
              key={language.code}
              type="button"
              onClick={() => {
                setOpen(false);
                props.onChange(language.code);
              }}
              className="flex h-10 w-full items-center gap-3 rounded-control px-2.5 text-body text-fg-2 transition-colors duration-150 hover:bg-white/6 hover:text-fg"
            >
              <Flag code={language.code} />
              <span className="min-w-0 flex-1 truncate text-left">{language.nativeName}</span>
              {language.code === props.value && (
                <Check {...ICON_SM} className="flex-none text-fg" />
              )}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}
