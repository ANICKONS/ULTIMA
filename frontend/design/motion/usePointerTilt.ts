// Наклон карточки за курсором и блик (1.x useTiltEffect, v2 usePointerTilt).
// Значения плавно догоняют цель в цикле requestAnimationFrame и пишутся прямо в style:
// React ничего не перерисовывает. Цикл крутится, только пока что-то движется;
// в покое `will-change` снимается, чтобы не держать лишний слой композитора.
// Только в «Жидком стекле» и без «меньше движения»; в минимализме остаётся подъём без наклона.
import { useCallback } from 'react';

const FRAME = '[data-tilt-frame]';
const TAU_FOLLOW = 70;
const TAU_ENTER = 90;
const TAU_RELEASE = 140;
const MAX_STEP = 64;
const KEYS = ['rx', 'ry', 'mx', 'my', 'th', 'tp'] as const;
type Key = (typeof KEYS)[number];
const SETTLED: Record<Key, number> = {
  rx: 0.01,
  ry: 0.01,
  mx: 0.05,
  my: 0.05,
  th: 0.001,
  tp: 0.001,
};

export interface TiltOptions {
  /** Градусы. */
  maxTilt?: number;
  /** Подъём при наведении, px. */
  lift?: number;
  scale?: number;
  perspective?: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function usePointerTilt({
  maxTilt = 8,
  lift = 0,
  scale = 1,
  perspective = 1000,
}: TiltOptions = {}) {
  return useCallback(
    (node: HTMLElement | null) =>
      node === null ? undefined : attach(node, { maxTilt, lift, scale, perspective }),
    [maxTilt, lift, scale, perspective],
  );
}

function attach(host: HTMLElement, options: Required<TiltOptions>): () => void {
  const style = host.style;
  const tiltElement = host.classList.contains('tilt')
    ? host
    : host.querySelector<HTMLElement>('.tilt');
  const current: Record<Key, number> = { rx: 0, ry: 0, mx: 50, my: 50, th: 0, tp: 0 };
  const target: Record<Key, number> = { ...current };
  let frame = 0;
  let last = 0;
  let hovered = false;

  style.setProperty('--tilt-lift', `${options.lift}px`);
  style.setProperty('--tilt-scale', String(options.scale));
  style.setProperty('--tilt-perspective', `${options.perspective}px`);

  const root = document.documentElement;
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => reducedQuery.matches || root.dataset.motion === 'reduced';
  const canTilt = () => options.maxTilt > 0 && root.dataset.theme === 'glass' && !reduced();

  const write = () => {
    style.setProperty('--rx', `${current.rx.toFixed(3)}deg`);
    style.setProperty('--ry', `${current.ry.toFixed(3)}deg`);
    style.setProperty('--mx', `${current.mx.toFixed(2)}%`);
    style.setProperty('--my', `${current.my.toFixed(2)}%`);
    style.setProperty('--th', current.th.toFixed(4));
    style.setProperty('--tp', current.tp.toFixed(4));
  };

  const tick = (now: number) => {
    const step = Math.min(MAX_STEP, now - last);
    last = now;
    let moving = false;
    for (const key of KEYS) {
      const tau = !hovered ? TAU_RELEASE : key === 'th' || key === 'tp' ? TAU_ENTER : TAU_FOLLOW;
      const delta = target[key] - current[key];
      if (Math.abs(delta) <= SETTLED[key]) current[key] = target[key];
      else {
        current[key] += delta * (1 - Math.exp(-step / tau));
        moving = true;
      }
    }
    write();
    if (moving) {
      frame = requestAnimationFrame(tick);
      return;
    }
    frame = 0;
    if (tiltElement !== null && current.th === 0) tiltElement.style.removeProperty('will-change');
  };

  const run = () => {
    if (tiltElement !== null && !reduced()) tiltElement.style.willChange = 'transform';
    if (frame !== 0) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const aim = (event: PointerEvent) => {
    const frameElement = host.querySelector<HTMLElement>(FRAME) ?? host;
    const rect = host.getBoundingClientRect();
    const left = frameElement === host ? 0 : frameElement.offsetLeft;
    const top = frameElement === host ? 0 : frameElement.offsetTop;
    const x = clamp01((event.clientX - rect.left - left) / (frameElement.offsetWidth || 1));
    const y = clamp01((event.clientY - rect.top - top) / (frameElement.offsetHeight || 1));
    target.mx = x * 100;
    target.my = y * 100;
    target.th = reduced() ? 0 : 1;
    if (canTilt()) {
      target.ry = (x - 0.5) * 2 * options.maxTilt;
      target.rx = -(y - 0.5) * 2 * options.maxTilt;
    } else {
      target.rx = 0;
      target.ry = 0;
    }
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    if (!hovered) {
      hovered = true;
      aim(event);
      current.mx = target.mx;
      current.my = target.my;
    } else aim(event);
    run();
  };
  const onLeave = () => {
    if (!hovered) return;
    hovered = false;
    target.rx = 0;
    target.ry = 0;
    target.tp = 0;
    target.th = 0;
    run();
  };
  const onDown = (event: PointerEvent) => {
    if (!hovered || event.button !== 0 || reduced()) return;
    target.tp = 1;
    run();
  };
  const onUp = () => {
    if (target.tp === 0) return;
    target.tp = 0;
    run();
  };

  host.addEventListener('pointerenter', onMove);
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerleave', onLeave);
  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);
  return () => {
    cancelAnimationFrame(frame);
    host.removeEventListener('pointerenter', onMove);
    host.removeEventListener('pointermove', onMove);
    host.removeEventListener('pointerleave', onLeave);
    host.removeEventListener('pointerdown', onDown);
    host.removeEventListener('pointerup', onUp);
    host.removeEventListener('pointercancel', onUp);
  };
}
