// Искра дома: от помощи отказались в первый раз — она улетает в свой значок в заголовке, значок
// вздрагивает, и Искра выглядывает из-под него: «я тут». Через пару секунд прячется обратно.
// Дальше — без полёта и пузыря: к значку летит искорка, значок вспыхивает (HomeBlink).
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Iskra } from '../../design/primitives/Iskra';
import { useT } from '../../locales/i18n';
import { findAnchor } from './anchors';
import { flyHome, tuckHome } from './flight';
import { iskraHomeDone } from './lesson-store';
import { richPlain } from './rich-text';
import { RichText } from './RichText';
import { useTyping } from './use-typing';

/** Искра выглядывает столько, потом прячется. */
const PEEK_MS = 3_600;
const HIDE_MS = 420;
const BUBBLE_WIDTH = 252;
const MARGIN = 12;
/** Пузырь — слева от Искры, как у Искры в углу: столько от её середины. */
const BUBBLE_GAP = 30;

interface Place {
  /** Середина значка и низ заголовка: отсюда Искра выглядывает. */
  left: number;
  top: number;
  /** Левый край пузыря — относительно Искры. */
  bubble: number;
}

function placeOf(): Place | null {
  const icon = findAnchor('help');
  if (icon === null) return null;
  const rect = icon.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const top = document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? rect.bottom;
  const left = Math.max(MARGIN, center - BUBBLE_GAP - BUBBLE_WIDTH);
  return { left: center, top, bubble: left - center };
}

/** Значок вспыхивает и от него расходятся два кольца (lessons.css, `data-blink`). */
const BLINK_MS = 1_300;

/**
 * Второй и следующие отказы: без полёта и «Я тут!». Искра в углу сворачивается на месте, от
 * неё к значку в заголовке летит искорка (flight.ts, `tuckHome`), а значок вспыхивает и от
 * него расходятся кольца — видно, куда она спряталась.
 */
export function HomeBlink() {
  const [owner] = useState(() => ({}));
  useLayoutEffect(() => {
    const button = findAnchor('help');
    const icon = button?.querySelector<HTMLElement>('.help-iskra') ?? null;
    if (button === null || icon === null) {
      iskraHomeDone();
      return undefined;
    }
    const { land, stop } = tuckHome(owner, button);
    const blink = setTimeout(() => (icon.dataset.blink = ''), land);
    const done = setTimeout(iskraHomeDone, land + BLINK_MS);
    return () => {
      stop();
      clearTimeout(blink);
      clearTimeout(done);
      delete icon.dataset.blink;
    };
  }, [owner]);
  return null;
}

export function HomePeek() {
  const t = useT();
  const [owner] = useState(() => ({}));
  const [place] = useState(placeOf);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const root = useRef<HTMLDivElement>(null);
  const typing = useTyping(t.lessons.home);

  useLayoutEffect(() => {
    const icon = findAnchor('help');
    const node = root.current;
    if (icon === null || node === null) {
      iskraHomeDone();
      return undefined;
    }
    // Искра летит из угла (или с карточки) в значок, а выглядывает, когда села.
    const { land, stop } = flyHome(owner, icon);
    node.style.setProperty('--land', `${Math.round(land)}ms`);
    const hide = setTimeout(() => setPhase('out'), land + PEEK_MS);
    const done = setTimeout(iskraHomeDone, land + PEEK_MS + HIDE_MS);
    return () => {
      stop();
      clearTimeout(hide);
      clearTimeout(done);
    };
  }, [owner]);

  if (place === null) return null;
  return createPortal(
    <div
      ref={root}
      className="iskra-peek"
      data-phase={phase}
      style={{ left: place.left, top: place.top }}
    >
      <div className="iskra-peek-hole" aria-hidden>
        <div className="iskra-peek-body">
          <Iskra size={42} mood="wink" />
        </div>
      </div>
      <div
        className="iskra-peek-bubble mat-popover"
        role="status"
        style={{ left: place.bubble, width: BUBBLE_WIDTH }}
      >
        <p className="iskra-dock-text lesson-typed">
          <span className="lesson-typed-room" aria-hidden>
            <RichText text={t.lessons.home} />
          </span>
          <span className="lesson-typed-live" aria-hidden>
            <RichText text={t.lessons.home} count={typing.count} />
          </span>
          <span className="sr-only">{richPlain(t.lessons.home, t.titlebar.help)}</span>
        </p>
      </div>
    </div>,
    document.body,
  );
}
