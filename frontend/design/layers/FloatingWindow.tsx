// Парящее окно (развитие ModalCore из 1.x): стекло поверх «прожектора», окно вырастает
// из кнопки, которая его открыла, и уходит обратно. Окно над окном отодвигает нижнее вглубь.
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../locales/i18n';
import { cx, ICON } from '../cx';
import { usePresence } from '../motion/presence';
import { focusables, useLayer } from './layers';

const SIZES = {
  sm: 'w-[min(420px,calc(100vw-48px))]',
  md: 'w-[min(540px,calc(100vw-48px))]',
  lg: 'w-[min(720px,calc(100vw-48px))]',
  xl: 'w-[min(920px,calc(100vw-48px))]',
} as const;

export interface FloatingWindowProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  /** Элемент, из которого окно вырастает (обычно кнопка, которая его открыла). */
  origin?: HTMLElement | null;
  size?: keyof typeof SIZES;
  /** Высота тела: по содержимому или фиксированная доля экрана. */
  height?: 'auto' | 'tall';
  /** Можно ли закрыть Esc, кликом мимо и крестиком. Соглашение закрыть нельзя. */
  dismissible?: boolean;
  /** Якорь урока у крестика (`data-lesson`). */
  closeAnchor?: string;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  bodyClassName?: string;
  /**
   * Прокручивается ли тело окна. `false` — прокрутку ведёт содержимое (настройки с
   * разделами): тогда тело обрезает края, и анимация появления раздела не вызывает
   * у окна мелькающую полосу прокрутки.
   */
  bodyScroll?: boolean;
  /** Без заголовка и разделителя: окно загрузки. Заголовок остаётся подписью для диктора. */
  bare?: boolean;
}

export function FloatingWindow(props: FloatingWindowProps) {
  const { mounted, state } = usePresence(props.open, 260);
  if (!mounted) return null;
  return createPortal(<WindowLayer {...props} state={state} />, document.body);
}

function WindowLayer(props: FloatingWindowProps & { state: 'enter' | 'open' | 'exit' }) {
  const t = useT();
  const dismissible = props.dismissible ?? true;
  const { covered } = useLayer({
    active: props.open,
    modal: true,
    onDismiss: dismissible ? props.onClose : null,
  });
  const panelRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  // Откуда расти: смещение центра кнопки от центра экрана.
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const origin = props.origin;
    if (layer === null || origin == null) return;
    const rect = origin.getBoundingClientRect();
    layer.style.setProperty('--from-x', `${rect.left + rect.width / 2 - window.innerWidth / 2}px`);
    layer.style.setProperty('--from-y', `${rect.top + rect.height / 2 - window.innerHeight / 2}px`);
  }, [props.origin]);

  // Фокус внутрь окна при открытии и обратно к кнопке при закрытии.
  useEffect(() => {
    restoreRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel !== null) (focusables(panel)[0] ?? panel).focus({ preventScroll: true });
    return () => {
      restoreRef.current?.focus({ preventScroll: true });
    };
  }, []);

  const trapTab = (event: React.KeyboardEvent) => {
    if (event.key !== 'Tab' || panelRef.current === null) return;
    const items = focusables(panelRef.current);
    if (items.length === 0) return;
    const first = items[0];
    const last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div
      ref={layerRef}
      className="window-layer fixed inset-x-0 top-[var(--titlebar-h)] bottom-0 z-[var(--z-window)] flex items-center justify-center p-6"
      data-state={props.state}
      data-covered={covered ? '' : undefined}
      inert={covered || props.state === 'exit'}
    >
      <div
        className="mat-overlay absolute inset-0"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget && dismissible) props.onClose();
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          props.bare === true && typeof props.title === 'string' ? props.title : undefined
        }
        tabIndex={-1}
        onKeyDown={trapTab}
        className={cx(
          'window-panel mat-window relative flex max-h-[calc(100vh-var(--titlebar-h)-48px)] flex-col outline-none',
          SIZES[props.size ?? 'md'],
          props.height === 'tall' && 'h-[min(660px,calc(100vh-var(--titlebar-h)-48px))]',
        )}
        style={{ '--origin': 'center' } as CSSProperties}
      >
        {props.bare !== true && (
          <>
            <header className="flex items-center gap-3.5 px-6 pt-5 pb-4">
              {props.icon !== undefined && (
                <span className="squircle mat-raised size-10 text-fg">{props.icon}</span>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-title font-semibold tracking-wide text-fg">
                  {props.title}
                </h2>
                {props.subtitle !== undefined && (
                  <p className="truncate text-label text-fg-3">{props.subtitle}</p>
                )}
              </div>
              {props.headerExtra}
              {dismissible && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-sm rounded-full"
                  aria-label={t.common.close}
                  data-lesson={props.closeAnchor}
                  onClick={props.onClose}
                >
                  <X {...ICON} />
                </button>
              )}
            </header>
            <div className="mx-6 h-px bg-line-subtle" />
          </>
        )}
        <div
          className={cx(
            'min-h-0 flex-1',
            props.bodyScroll === false ? 'overflow-hidden' : 'overflow-y-auto',
            props.bodyClassName ?? 'px-6 py-5',
          )}
        >
          {props.children}
        </div>
        {props.footer !== undefined && (
          <footer className="flex items-center justify-end gap-3 border-t border-line-subtle px-6 py-4">
            {props.footer}
          </footer>
        )}
      </div>
    </div>
  );
}
