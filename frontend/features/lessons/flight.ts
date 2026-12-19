// Перелёты Искры между её местами: карточка шага, Искра в углу окна, значок в заголовке.
// Место, которое уходит, сворачивается в Искру; Искра взлетает и ждёт, где появится новое
// место, летит туда по дуге со шлейфом искорок, и новое место раскрывается из неё. В воздухе
// всегда одна Искра: быстрое «Дальше» ведёт её дальше с того места, где она сейчас.
// Это украшение поверх всего: копии DOM без кликов и диктора; при «меньше движения» — ничего.
import type { Box } from './placement';

/** Ушедшее место ещё ждёт преемника столько. */
const HANDOFF_MS = 1_500;
/** Искра без нового места парит столько, потом тает. */
const HOVER_MS = 650;
const HOVER_FADE_MS = 260;
/** Карточка сворачивается в Искру. */
const FOLD_MS = 260;
/** Искра взлетает, пока карточка ещё сворачивается. */
const LIFTOFF_MS = 120;
/** Новое место раскрывается из Искры. */
const UNFOLD_MS = 420;
/** Шаг искорок шлейфа. */
const TRAIL_EVERY_MS = 34;
/** Слой над уроком (--z-tour 62), под всплывающими списками (65). */
const Z = '63';

/** Вырез и обводка шага: следующий шаг ведёт их отсюда. */
export interface SpotFrame {
  hole: Box | null;
  ring: Box | null;
}

interface Spot extends SpotFrame {
  owner: object;
  /** Место — карточка шага (у неё есть вырез и обводка, пусть и никакие). */
  framed: boolean;
  surface: HTMLElement;
  avatar: HTMLElement;
  surfaceBox: Box;
  avatarBox: Box;
  left: number;
  launched: boolean;
  /** Место, которое приняло Искру (StrictMode монтирует его дважды — второй раз тоже оно). */
  takenBy: object | null;
}

interface Flyer {
  node: HTMLDivElement;
  /** Размер копии значка; дальше — масштаб. */
  base: number;
  x: number;
  y: number;
  size: number;
  opacity: number;
  /** Куда летит; `null` — парит и ждёт. */
  target: (() => Box | null) | null;
  from: { x: number; y: number; size: number };
  start: number;
  duration: number;
  hoverUntil: number;
  /** Когда взлетела (или снова стала ждать): от этого — пауза на взлёт и покачивание. */
  launchedAt: number;
  /** Садится в значок заголовка: на подлёте тает. */
  fade: boolean;
  lastSpark: number;
  frame: number;
}

const spots: Spot[] = [];
let flyer: Flyer | null = null;
let typingHold = 0;

export const reducedMotion = (): boolean =>
  document.documentElement.dataset.motion === 'reduced' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** До этого момента реплика не печатается: место ещё не раскрылось. */
export const typingHoldUntil = (): number => typingHold;

const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
};
const centerOf = (box: Box) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
const px = (value: number) => `${Math.round(value * 10) / 10}px`;
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Место уходит (из очистки `useLayoutEffect`: DOM ещё на месте). Запомнить, где были
 * карточка, Искра, вырез и обводка. Взлёт — когда место правда пропало (StrictMode снимает и
 * сразу возвращает эффекты), а если новое место появилось в той же отрисовке — сразу.
 * `expect` — ждать ли нового места (урок идёт); нет — место просто сворачивается.
 */
export function leaveSpot(
  owner: object,
  surface: HTMLElement,
  avatar: HTMLElement,
  frame: SpotFrame | null,
  expect: () => boolean,
): void {
  if (!surface.isConnected) return;
  const spot: Spot = {
    owner,
    surface,
    avatar,
    surfaceBox: boxOf(surface),
    avatarBox: boxOf(avatar),
    framed: frame !== null,
    hole: frame?.hole ?? null,
    ring: frame?.ring ?? null,
    left: performance.now(),
    launched: false,
    takenBy: null,
  };
  spots.push(spot);
  if (spots.length > 4) spots.shift();
  queueMicrotask(() => {
    if (!spot.launched && !surface.isConnected) launch(spot, expect());
  });
}

/** Ушедшее место, из которого может прилететь Искра. */
function freshSpot(owner: object): Spot | null {
  for (let at = spots.length - 1; at >= 0; at -= 1) {
    const spot = spots[at];
    if (spot === undefined || spot.owner === owner || spot.surface.isConnected) continue;
    if (performance.now() - spot.left > HANDOFF_MS) return null;
    if (spot.takenBy !== null && spot.takenBy !== owner) return null;
    return spot;
  }
  return null;
}

/** Откуда плывут вырез и обводка нового шага: из шага, который только что ушёл. */
export function frameFrom(owner: object): SpotFrame | null {
  if (reducedMotion()) return null;
  const spot = freshSpot(owner);
  return spot === null || !spot.framed ? null : { hole: spot.hole, ring: spot.ring };
}

/** Взлёт: карточка сворачивается, Искра поднимается и ждёт новое место. */
function launch(spot: Spot, expect: boolean): void {
  if (spot.launched) return;
  spot.launched = true;
  if (reducedMotion()) return;
  foldGhost(spot, expect);
  if (!expect) return;
  const now = performance.now();
  if (flyer === null) flyer = createFlyer(spot);
  flyer.target = null;
  flyer.fade = false;
  flyer.opacity = 1;
  flyer.launchedAt = now;
  flyer.hoverUntil = now + HOVER_MS;
}

/** Копия ушедшего места сворачивается в Искру (или в точку, если Искра не полетит). */
function foldGhost(spot: Spot, keepIskra: boolean): void {
  const ghost = spot.surface.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('role');
  ghost.removeAttribute('aria-label');
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: px(spot.surfaceBox.left),
    top: px(spot.surfaceBox.top),
    right: 'auto',
    bottom: 'auto',
    width: px(spot.surfaceBox.width),
    height: px(spot.surfaceBox.height),
    margin: '0',
    zIndex: Z,
    pointerEvents: 'none',
    animation: 'none',
    transition: 'none',
  });
  if (keepIskra) {
    // Искра улетает сама: в копии её нет.
    for (const node of ghost.querySelectorAll<HTMLElement>('[data-iskra-avatar]')) {
      node.style.visibility = 'hidden';
    }
  }
  document.body.append(ghost);
  const at = {
    x: spot.avatarBox.left + spot.avatarBox.width / 2 - spot.surfaceBox.left,
    y: spot.avatarBox.top + spot.avatarBox.height / 2 - spot.surfaceBox.top,
  };
  const inner = keepIskra ? spot.avatarBox.width / 2 : 0;
  const animation = ghost.animate(
    [
      {
        clipPath: `circle(${px(farthest(at, spot.surfaceBox))} at ${px(at.x)} ${px(at.y)})`,
        opacity: 1,
        transform: 'scale(1)',
      },
      { opacity: 1, offset: 0.5 },
      {
        clipPath: `circle(${px(inner)} at ${px(at.x)} ${px(at.y)})`,
        opacity: 0,
        transform: 'scale(0.96)',
      },
    ],
    {
      duration: FOLD_MS,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
      fill: 'forwards',
    },
  );
  ghost.style.transformOrigin = `${px(at.x)} ${px(at.y)}`;
  animation.onfinish = () => ghost.remove();
  animation.oncancel = () => ghost.remove();
}

/** Самый дальний угол прямоугольника от точки внутри него: до него раскрывается круг. */
function farthest(at: { x: number; y: number }, box: Box): number {
  return Math.max(
    Math.hypot(at.x, at.y),
    Math.hypot(box.width - at.x, at.y),
    Math.hypot(at.x, box.height - at.y),
    Math.hypot(box.width - at.x, box.height - at.y),
  );
}

function createFlyer(spot: Spot): Flyer {
  const node = document.createElement('div');
  node.className = 'iskra-flyer';
  node.setAttribute('aria-hidden', 'true');
  const svg = spot.avatar.querySelector('svg')?.cloneNode(true);
  if (svg instanceof SVGElement) node.append(svg);
  const base = spot.avatarBox.width;
  Object.assign(node.style, {
    width: px(base),
    height: px(base),
    zIndex: Z,
    transform: `translate(${px(spot.avatarBox.left)}, ${px(spot.avatarBox.top)})`,
  });
  document.body.append(node);
  const center = centerOf(spot.avatarBox);
  const created: Flyer = {
    node,
    base,
    x: center.x,
    y: center.y,
    size: base,
    opacity: 1,
    target: null,
    from: { x: center.x, y: center.y, size: base },
    start: 0,
    duration: 0,
    hoverUntil: performance.now() + HOVER_MS,
    launchedAt: performance.now(),
    fade: false,
    lastSpark: 0,
    frame: 0,
  };
  created.frame = requestAnimationFrame(tickFlyer);
  return created;
}

function removeFlyer(): void {
  if (flyer === null) return;
  cancelAnimationFrame(flyer.frame);
  flyer.node.remove();
  flyer = null;
}

/** Сколько лететь: дальше — дольше, но без затяжки; на месте — нисколько. */
const flightMs = (distance: number): number =>
  distance < 8 ? 0 : Math.min(720, Math.max(460, 340 + distance * 0.32));

function tickFlyer(now: number): void {
  const current = flyer;
  if (current === null) return;
  let tilt = 0;
  let puff = 1;
  // Парит — чуть покачивается; летит — по дуге, слегка накреняясь и «вдыхая» посередине.
  let bob = Math.sin((now - current.launchedAt) / 240) * 2.5;
  if (current.target === null) {
    if (now > current.hoverUntil) {
      current.opacity = Math.max(0, 1 - (now - current.hoverUntil) / HOVER_FADE_MS);
      if (current.opacity === 0) {
        removeFlyer();
        return;
      }
    }
  } else {
    bob = 0;
    const box = current.target();
    // До старта (пауза на взлёт) — на месте, даже если лететь некуда (место на том же месте).
    const t =
      now < current.start
        ? 0
        : current.duration === 0
          ? 1
          : Math.min(1, (now - current.start) / current.duration);
    if (box !== null) {
      const end = centerOf(box);
      const origin = current.from;
      const dx = end.x - origin.x;
      const dy = end.y - origin.y;
      const length = Math.hypot(dx, dy);
      // Дуга: середина пути приподнята от прямой.
      let nx = length === 0 ? 0 : -dy / length;
      let ny = length === 0 ? 0 : dx / length;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
      const arc = Math.min(160, length * 0.3);
      const control = { x: origin.x + dx / 2 + nx * arc, y: origin.y + dy / 2 + ny * arc };
      const p = easeInOut(t);
      current.x = (1 - p) ** 2 * origin.x + 2 * (1 - p) * p * control.x + p ** 2 * end.x;
      current.y = (1 - p) ** 2 * origin.y + 2 * (1 - p) * p * control.y + p ** 2 * end.y;
      current.size = origin.size + (box.width - origin.size) * p;
      tilt = Math.sin(Math.PI * t) * 14 * Math.sign(dx || 1);
      puff = 1 + 0.14 * Math.sin(Math.PI * t);
      current.opacity = current.fade && t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      if (t > 0.04 && t < 0.97 && now - current.lastSpark > TRAIL_EVERY_MS) {
        current.lastSpark = now;
        spark(current.x, current.y, current.size);
      }
    }
    if (t >= 1) {
      removeFlyer();
      return;
    }
  }
  const scale = (current.size / current.base) * puff;
  current.node.style.opacity = String(current.opacity);
  current.node.style.transform = `translate(${px(current.x - current.base / 2)}, ${px(current.y + bob - current.base / 2)}) scale(${scale}) rotate(${tilt}deg)`;
  current.frame = requestAnimationFrame(tickFlyer);
}

/** Искорка шлейфа: тает и опускается (iskra.css). */
function spark(x: number, y: number, size: number): void {
  const node = document.createElement('i');
  node.className = 'iskra-trail';
  node.setAttribute('aria-hidden', 'true');
  const dot = 2.5 + Math.random() * (size > 60 ? 5 : 3.5);
  const spread = size * 0.25;
  Object.assign(node.style, {
    left: px(x + (Math.random() - 0.5) * spread - dot / 2),
    top: px(y + (Math.random() - 0.5) * spread - dot / 2),
    width: px(dot),
    height: px(dot),
    zIndex: Z,
  });
  node.addEventListener('animationend', () => node.remove());
  document.body.append(node);
}

/** Направить Искру в воздухе к месту; возвращает, через сколько мс она сядет. */
function steer(to: () => Box | null, fade: boolean): number {
  const current = flyer;
  const box = to();
  if (current === null || box === null) return 0;
  const now = performance.now();
  const end = centerOf(box);
  const distance = Math.hypot(end.x - current.x, end.y - current.y);
  // Только что взлетела — даём карточке начать сворачиваться.
  const delay = Math.max(0, current.launchedAt + LIFTOFF_MS - now);
  current.from = { x: current.x, y: current.y, size: current.size };
  current.start = now + delay;
  current.duration = flightMs(distance);
  current.target = to;
  current.fade = fade;
  return delay + current.duration;
}

/**
 * Новое место (карточка шага, Искра в углу) появилось. Если Искра только что была в другом
 * месте, она прилетает оттуда, и место раскрывается из неё. `flying` — так и вышло (тогда у
 * места не играет обычное появление).
 */
export function arrive(
  owner: object,
  surface: HTMLElement,
  avatar: HTMLElement,
): { flying: boolean; stop: () => void } {
  const idle = { flying: false, stop: () => undefined };
  if (reducedMotion()) return idle;
  const spot = freshSpot(owner);
  if (spot !== null) {
    spot.takenBy = owner;
    launch(spot, true);
  }
  if (flyer === null) return idle;
  // Место раскрывается из Искры — обычное появление (подъём, проявление) не нужно.
  const entrance = surface.style.animation;
  surface.style.animation = 'none';
  const to = () => (avatar.isConnected ? boxOf(avatar) : null);
  const land = Math.max(spot === null ? 0 : FOLD_MS * 0.55, steer(to, false));
  typingHold = performance.now() + land + UNFOLD_MS * 0.55;

  const surfaceBox = boxOf(surface);
  const target = boxOf(avatar);
  const at = {
    x: target.left + target.width / 2 - surfaceBox.left,
    y: target.top + target.height / 2 - surfaceBox.top,
  };
  // Своя Искра места появляется, когда прилетевшая села на её место.
  const wait = avatar.animate([{ opacity: 0 }, { opacity: 0 }], { duration: land });
  const unfold = surface.animate(
    [
      {
        clipPath: `circle(${px(target.width / 2)} at ${px(at.x)} ${px(at.y)})`,
        opacity: 0,
      },
      { opacity: 1, offset: 0.1 },
      {
        clipPath: `circle(${px(farthest(at, surfaceBox) + 4)} at ${px(at.x)} ${px(at.y)})`,
        opacity: 1,
      },
    ],
    {
      duration: UNFOLD_MS,
      delay: Math.max(0, land - 30),
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
      fill: 'backwards',
    },
  );
  return {
    flying: true,
    stop: () => {
      wait.cancel();
      unfold.cancel();
      surface.style.animation = entrance;
      // Место ушло, не дождавшись Искры: она снова парит и ждёт.
      if (flyer?.target === to) {
        flyer.target = null;
        flyer.launchedAt = performance.now();
        flyer.hoverUntil = flyer.launchedAt + HOVER_MS;
      }
    },
  };
}

/** Искорка от Искры в углу до значка в заголовке. */
const COMET_MS = 480;

/**
 * Отказ не в первый раз: Искра в углу сворачивается на месте, а от неё к значку в заголовке
 * по короткой дуге летит искорка со шлейфом — видно, куда она спряталась. Возвращает, через
 * сколько мс искорка долетела (тогда вспыхивает значок), и отмену.
 */
export function tuckHome(owner: object, icon: HTMLElement): { land: number; stop: () => void } {
  const idle = { land: 0, stop: () => undefined };
  const spot = freshSpot(owner);
  if (spot === null) return idle;
  spot.takenBy = owner;
  // Свернуть место может только первый вызов (StrictMode повторяет эффект).
  if (!spot.launched) {
    spot.launched = true;
    if (!reducedMotion()) foldGhost(spot, false);
  }
  if (reducedMotion()) return idle;

  const from = centerOf(spot.avatarBox);
  const end = centerOf(boxOf(icon));
  const dx = end.x - from.x;
  const dy = end.y - from.y;
  const length = Math.hypot(dx, dy);
  // Дуга — в сторону от прямой, как у полёта Искры, но ниже.
  const arc = Math.min(90, length * 0.18);
  const nx = length === 0 ? 0 : dy / length;
  const ny = length === 0 ? 0 : -dx / length;
  const control = { x: from.x + dx / 2 + nx * arc, y: from.y + dy / 2 + ny * arc };
  const node = document.createElement('i');
  node.className = 'iskra-comet';
  node.setAttribute('aria-hidden', 'true');
  node.style.zIndex = Z;
  document.body.append(node);

  // Взлетает, когда место наполовину свернулось.
  const start = performance.now() + FOLD_MS * 0.5;
  let lastSpark = 0;
  let frame = 0;
  const tick = (now: number) => {
    const t = Math.max(0, Math.min(1, (now - start) / COMET_MS));
    const p = easeInOut(t);
    const x = (1 - p) ** 2 * from.x + 2 * (1 - p) * p * control.x + p ** 2 * end.x;
    const y = (1 - p) ** 2 * from.y + 2 * (1 - p) * p * control.y + p ** 2 * end.y;
    node.style.transform = `translate(${px(x)}, ${px(y)}) scale(${1 - 0.35 * p})`;
    node.style.opacity = t === 0 ? '0' : '1';
    if (t > 0.05 && t < 0.95 && now - lastSpark > TRAIL_EVERY_MS) {
      lastSpark = now;
      spark(x, y, 16);
    }
    if (t >= 1) {
      node.remove();
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return {
    land: FOLD_MS * 0.5 + COMET_MS,
    stop: () => {
      cancelAnimationFrame(frame);
      node.remove();
    },
  };
}

/**
 * «Не сейчас»: Искра улетает в свой значок в заголовке и там тает, значок вздрагивает.
 * Возвращает, через сколько мс она села (тогда выглядывает из-под значка), и отмену.
 */
export function flyHome(owner: object, icon: HTMLElement): { land: number; stop: () => void } {
  if (reducedMotion()) return { land: 0, stop: () => undefined };
  const spot = freshSpot(owner);
  if (spot !== null) {
    spot.takenBy = owner;
    launch(spot, true);
  }
  const target = boxOf(icon);
  const land = flyer === null ? 0 : steer(() => target, true);
  typingHold = performance.now() + land + 560;
  const pop = icon.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.5) rotate(-14deg)', offset: 0.35 },
      { transform: 'scale(0.9) rotate(5deg)', offset: 0.7 },
      { transform: 'scale(1)' },
    ],
    { duration: 560, delay: Math.max(0, land - 80), easing: 'ease-out' },
  );
  return { land, stop: () => pop.cancel() };
}
