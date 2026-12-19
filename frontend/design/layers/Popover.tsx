// Поповер, привязанный к кнопке: раскрывается из неё (морф 1.x у профиля и панели
// интеграции), закрывается Esc, кликом мимо или повторным нажатием на кнопку.
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import { usePresence } from '../motion/presence';
import { useLayer } from './layers';

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement | null>;
  placement?: 'bottom-end' | 'bottom-start';
  width?: number;
  className?: string;
  children: ReactNode;
}

const GAP = 8;
const MARGIN = 12;

export function Popover(props: PopoverProps) {
  const { mounted, state } = usePresence(props.open, 220);
  if (!mounted) return null;
  return createPortal(<PopoverPanel {...props} state={state} />, document.body);
}

function PopoverPanel(props: PopoverProps & { state: 'enter' | 'open' | 'exit' }) {
  useLayer({ active: props.open, modal: false, onDismiss: props.onClose });
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  const [side, setSide] = useState<'top' | 'bottom'>('bottom');
  const width = props.width ?? 340;
  const placement = props.placement ?? 'bottom-end';

  useLayoutEffect(() => {
    const place = () => {
      const anchor = props.anchor.current;
      if (anchor === null) return;
      const rect = anchor.getBoundingClientRect();
      const left =
        placement === 'bottom-end'
          ? Math.max(MARGIN, rect.right - width)
          : Math.min(window.innerWidth - width - MARGIN, rect.left);
      const horizontal = placement === 'bottom-end' ? 'right' : 'left';
      // Снизу не помещается, а сверху места больше — раскрываемся вверх (меню карточки
      // у нижнего края окна сплющивалось до полоски).
      const height = panelRef.current?.scrollHeight ?? 0;
      const below = window.innerHeight - rect.bottom - GAP - MARGIN;
      const above = rect.top - GAP - MARGIN;
      const up = height > below && above > below;
      setSide(up ? 'top' : 'bottom');
      setPosition(
        up
          ? ({
              bottom: window.innerHeight - rect.top + GAP,
              left,
              width,
              maxHeight: above,
              '--origin': `bottom ${horizontal}`,
            } as CSSProperties)
          : ({
              top: rect.bottom + GAP,
              left,
              width,
              maxHeight: below,
              '--origin': `top ${horizontal}`,
            } as CSSProperties),
      );
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [props.anchor, placement, width]);

  // Клик мимо поповера и его кнопки закрывает его.
  useLayoutEffect(() => {
    if (!props.open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || props.anchor.current?.contains(target)) return;
      // Окна и урок поверх поповера — не «мимо»: урок ведёт по его строкам.
      if ((target as Element).closest?.('.window-layer, .lesson-layer')) return;
      props.onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [props]);

  return (
    <div
      ref={panelRef}
      className={cx(
        'popover-panel mat-popover fixed z-[var(--z-popover)] flex flex-col overflow-hidden',
        props.className,
      )}
      data-state={props.state}
      data-side={side}
      style={position}
      inert={props.state === 'exit'}
    >
      {props.children}
    </div>
  );
}
