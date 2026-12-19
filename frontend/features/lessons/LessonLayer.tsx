// Слой уроков: затемнение с вырезом вокруг элемента шага и карточка Искры рядом с ним; пауза,
// если человек ушёл с экрана урока; поздравление в конце; предложение урока на новом экране.
//
// Урок не закрывается случайно: ни крестика, ни Esc, ни клика мимо. Клик мимо и Esc —
// Искра подсказывает, что делать; прервать урок можно только в «?». Элемент в вырезе
// работает: шаг-действие ждёт, пока человек сделает это сам (или «Сделай за меня»). Элемента
// нет — шаг ждёт его; так и не появился — карточка посередине, урок идёт дальше.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { canAutoTranslate } from '@shared/account';
import type { GameId } from '@shared/games';
import { useGame } from '../../app/games';
import { navigationStore, useRoute } from '../../app/navigation';
import { useUi } from '../../app/ui';
import { cx } from '../../design/cx';
import { useLayer, useModalCount } from '../../design/layers/layers';
import { Button } from '../../design/primitives/Button';
import { Iskra, type IskraMood } from '../../design/primitives/Iskra';
import { useT } from '../../locales/i18n';
import type { Messages } from '../../locales/ru';
import { useStore } from '../../shared/store';
import { useAccount } from '../account/account-store';
import { useProjectActions } from '../projects/project-actions';
import { findAnchor, findAnchors } from './anchors';
import { frameFrom, reducedMotion, type SpotFrame } from './flight';
import { HomeBlink, HomePeek } from './HomePeek';
import { CompleteDock, OfferDock, PausedDock } from './IskraDock';
import { IskraTag } from './IskraTag';
import {
  beginLesson,
  completeLesson,
  lessonStore,
  requestOf,
  markStepSeen,
  setLessonProgress,
  setLessonStep,
  startDetour,
  useIskraHome,
  useLessons,
  type LessonSession,
} from './lesson-store';
import { pathSteps } from './path';
import { placeCard, type Box } from './placement';
import { LESSON_BY_ID } from './registry';
import {
  hereKey,
  hereOf,
  isOn,
  openSampleMod,
  placeOf,
  requestSample,
  sampleRequests,
  SCREEN_READY,
  SETTINGS_SCREENS,
  type Here,
} from './screens';
import { richPlain } from './rich-text';
import { RichText } from './RichText';
import { canGoBack, progressOf, stepAfter, stepBefore } from './steps';
import type { LessonModule, LessonStep } from './types';
import { useIskraSpot } from './use-iskra-spot';
import { useTyping } from './use-typing';

/**
 * Сколько ждать элемент шага: первый шаг ждёт загрузку экрана (редактор читает мод); элемента
 * необязательного шага чаще всего просто нет — его долго не ждём, чтобы не было пустой паузы.
 */
const FIRST_ANCHOR_WAIT_MS = 10_000;
const ANCHOR_WAIT_MS = 1_500;
const OPTIONAL_WAIT_MS = 350;
/** Экран открыт, а то, от чего зависят шаги, ещё грузится: столько ждём, потом начинаем. */
const READY_WAIT_MS = 2_000;
/** Отступ выреза от элемента. */
const PAD = 6;
/** Обводка не ближе к краю окна: иначе её свечение обрезается. */
const RING_INSET = 3;
const CARD_WIDTH = 372;
/** Подсказка после клика мимо или Esc видна столько. */
const NUDGE_MS = 3_200;
/** Вырез и обводка плывут к новому шагу столько (дольше обычного слежения за элементом). */
const MOVE_MS = 700;
/** Условие шага `requires` ложно столько — шаг отменён (а не переход в редактор). */
const REQUIRES_GRACE_MS = 600;

export function LessonLayer() {
  const route = useRoute();
  const settingsUi = useUi((value) => value.settings);
  const state = useLessons((value) => value);
  const modals = useModalCount();
  const home = useIskraHome();
  const here = hereOf(route, settingsUi);
  const key = hereKey(here);

  // Запрошенный урок начинается, когда его экран открыт и готов: шаги смотрят на то, что на
  // нём есть (редактор сначала читает мод).
  useEffect(() => {
    const request = requestOf(lessonStore.get());
    if (request === null || state.session !== null) return undefined;
    const lesson = LESSON_BY_ID[request.id];
    if (!isOn(lesson.screen, request.gameId, here)) return undefined;
    let frame = 0;
    let shown: number | null = null;
    const tick = () => {
      if (findAnchor(SCREEN_READY[lesson.screen]) === null) shown = null;
      else {
        shown ??= performance.now();
        const known = lesson.ready?.(request.gameId) ?? true;
        if (known || performance.now() - shown > READY_WAIT_MS) {
          beginLesson(request.id, request.gameId, placeOf(navigationStore.get().route));
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state.request, state.session, key]); // eslint-disable-line react-hooks/exhaustive-deps -- экран — по ключу

  const session = state.session;
  let content = null;
  if (session !== null) {
    content =
      session.gameId === null ? (
        <AppSession key={session.run} session={session} here={here} modals={modals} />
      ) : (
        <GameSession
          key={session.run}
          session={session}
          gameId={session.gameId}
          here={here}
          modals={modals}
        />
      );
  } else if (requestOf(state) === null) {
    content = (
      <OfferDock key={key} here={here} hidden={modals > 0 || settingsUi.open || home !== null} />
    );
  }
  return (
    <>
      <SampleOpener />
      {content}
      {home !== null && (home.peek ? <HomePeek key={home.id} /> : <HomeBlink key={home.id} />)}
    </>
  );
}

interface SessionProps {
  session: LessonSession;
  here: Here;
  modals: number;
}

/** Урок о программе: шаги без игры. */
function AppSession(props: SessionProps) {
  const t = useT();
  const guest = !canAutoTranslate(useAccount((state) => state.tier));
  const lesson = LESSON_BY_ID[props.session.id];
  const steps = useMemo(
    () => (lesson.scope === 'app' ? lesson.steps({ t, guest }) : []),
    [lesson, t, guest],
  );
  return <Runtime {...props} lesson={lesson} steps={steps} />;
}

/** Урок по игре: шаги — по её возможностям, «Сделай за меня» открывает её пробный мод. */
function GameSession(props: SessionProps & { gameId: GameId }) {
  const { gameId } = props;
  const t = useT();
  const { descriptor } = useGame(gameId);
  const guest = !canAutoTranslate(useAccount((state) => state.tier));
  const openSample = useCallback(() => requestSample(gameId), [gameId]);
  const lesson = LESSON_BY_ID[props.session.id];
  const sample = descriptor.features.sampleMod;
  // Шаги собираются один раз на урок: условия шагов читают состояние сами. Урок начат из
  // другого — сначала путь до его экрана по кнопкам программы (path.ts).
  const from = props.session.from;
  const steps = useMemo(
    () =>
      lesson.scope === 'game'
        ? [
            ...(from === null ? [] : pathSteps(t, from, lesson.screen)),
            ...lesson.steps({ t, guest, gameId, descriptor, sample, openSample }),
          ]
        : [],
    [lesson, t, guest, gameId, descriptor, sample, openSample, from],
  );
  return <Runtime {...props} lesson={lesson} steps={steps} />;
}

/** Выполняет просьбы открыть пробный мод (screens.ts): действиям с проектами нужен хук игры. */
function SampleOpener() {
  const request = useStore(sampleRequests);
  if (request === null) return null;
  return <OpenSample key={request.at} gameId={request.gameId} />;
}

function OpenSample(props: { gameId: GameId }) {
  const actions = useProjectActions(props.gameId);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    openSampleMod(props.gameId, actions);
    sampleRequests.set(null);
  }, [props.gameId, actions]);
  return null;
}

function Runtime(
  props: SessionProps & {
    lesson: LessonModule;
    steps: readonly LessonStep[];
  },
) {
  const { session, lesson, steps, here, modals } = props;
  // Шаг такой, каким он был, когда до него дошли: условие и вариант (словарь не собран,
  // переводить нечего) не меняются у человека на глазах.
  const raw = steps[session.index];
  const reached = useMemo(
    () =>
      raw === undefined
        ? null
        : {
            step: raw.variant === undefined ? raw : { ...raw, ...raw.variant() },
            skip: raw.when?.() === false,
          },
    [raw],
  );
  const step = reached?.step;
  const skip = reached?.skip === true;
  const running = session.phase === 'run';

  // Урок кончился на шаге «сделаете потом» (`unfinished`) — он отложен, а не пройден.
  const move = useCallback(
    (from: number, direction: 1 | -1, cheer = false) => {
      const next = stepAfter(steps, from, direction);
      if (next === 'end') completeLesson(cheer, steps[from]?.unfinished?.() !== true);
      else if (next !== 'start') setLessonStep(next, direction, cheer);
    },
    [steps],
  );

  // Шага нет — урок пройден; условие шага ложно — дальше в ту же сторону (назад некуда — вперёд).
  useEffect(() => {
    if (!running) return;
    if (step === undefined) {
      completeLesson();
      return;
    }
    if (!skip) return;
    const back = session.direction === -1 && stepAfter(steps, session.index, -1) !== 'start';
    move(session.index, back ? -1 : 1);
  }, [running, step, skip, steps, session.index, session.direction, move]);

  // Номер шага и экран — для «?» (там «Продолжить» и «шаг 3 из 7»).
  useEffect(() => {
    if (running && step !== undefined) {
      setLessonProgress(
        progressOf(steps, session.index, session.seen),
        step.screen ?? lesson.screen,
      );
    }
  }, [running, step, steps, session.index, session.seen, lesson.screen]);
  // Шаг показан — он в счёте и потом.
  useEffect(() => {
    if (running && step !== undefined && !skip) markStepSeen(session.index);
  }, [running, step, skip, session.index]);
  // Шаг пришёл и ушёл (любым путём, и концом урока): модуль открывает нужную вкладку панели
  // и отпускает придержанный авто-перевод.
  useEffect(() => {
    if (!running || raw === undefined || skip) return undefined;
    raw.onShow?.();
    return () => raw.onLeave?.();
  }, [running, raw, skip]);

  // Шаг-действие проверяется каждый кадр, даже если человек ушёл с экрана шага: открыл мод —
  // уже в редакторе, а шаг «откройте мод» сделан.
  useEffect(() => {
    const action = step?.action;
    if (!running || skip || action === undefined) return undefined;
    let frame = 0;
    const tick = () => {
      if (action.done()) move(session.index, 1, true);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, step, skip, session.index, move]);

  // Условие шага перестало выполняться (окно нового проекта отменили) — назад, к шагу до окна.
  // Не сразу: между «Создать проект» и редактором окна уже нет, а экран ещё прежний.
  useEffect(() => {
    const requires = step?.requires;
    if (!running || requires === undefined) return undefined;
    let since: number | null = null;
    let frame = 0;
    const tick = () => {
      if (requires()) since = null;
      else {
        since ??= performance.now();
        if (performance.now() - since > REQUIRES_GRACE_MS) {
          const previous = stepBefore(steps, session.index);
          if (previous !== 'start') setLessonStep(previous, -1, false);
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, step, steps, session.index]);

  // Свои для каждого шага, но не новые на каждую перерисовку: шаг по ним следит за элементом.
  const index = session.index;
  const onNext = useCallback(() => {
    steps[index]?.onNext?.();
    move(index, 1);
  }, [steps, move, index]);
  const onBack = useCallback(() => move(index, -1), [move, index]);
  // «Пропустить»: модуль запоминает это (шаги, которым нужен этот, скроются) — и дальше.
  const onSkip = useCallback(() => {
    steps[index]?.onSkip?.();
    move(index, 1);
  }, [steps, move, index]);

  if (!running) return <CompleteDock session={session} lesson={lesson} here={here} />;
  if (step === undefined || skip) return null;
  // Сделано прямо сейчас: следующий шаг вот-вот, паузу между ними не показываем.
  if (step.action?.done() === true) return null;
  const screen = step.screen ?? lesson.screen;
  if (!isOn(screen, session.gameId, here)) {
    return modals > 0 ? null : <PausedDock session={session} lesson={lesson} screen={screen} />;
  }
  // Поверх открыто окно (открытие мода, настройки) — урок ждёт. Урок по настройкам идёт в их
  // окне, шаги нового проекта — в его окне.
  if (modals > (SETTINGS_SCREENS.has(screen) || step.inWindow === true ? 1 : 0)) return null;
  return (
    <StepView
      key={`${session.index}`}
      session={session}
      lesson={lesson}
      steps={steps}
      step={step}
      onNext={onNext}
      onBack={onBack}
      onSkip={onSkip}
      onDetour={() => {
        if (step.detour === undefined) return;
        startDetour(step.detour.lesson, session.gameId, screen, step.detour.resume);
      }}
    />
  );
}

/** Что Искра подсказывает на этом шаге: названия кнопок — с карточки. */
function nudgeText(t: Messages, kind: Nudge, step: LessonStep): string {
  const s = t.lessons.nudge;
  if (kind === 'choose') {
    return step.detour === undefined ? s.read : s.choose(step.detour.label, step.detour.skip);
  }
  if (kind === 'press') {
    const assist = step.action?.assist;
    return assist === undefined ? s.press : s.go(assist.label);
  }
  return s[kind];
}

/** Кнопка выхода шага (`exits`) в этой точке: клик по обложке над ней уходит ей. */
function exitAt(step: LessonStep, x: number, y: number): HTMLElement | null {
  for (const anchor of step.exits ?? []) {
    for (const element of findAnchors(anchor)) {
      const rect = element.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return element;
    }
  }
  return null;
}

/** Урок ещё идёт: ушедший шаг ждёт следующего (или поздравления). */
const lessonRunning = (): boolean => lessonStore.get().session !== null;

/** Прямоугольник нулевого размера в середине: из него раскрывается вырез. */
const collapsed = (box: Box): Box => ({
  left: box.left + box.width / 2,
  top: box.top + box.height / 2,
  width: 0,
  height: 0,
});

const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height));

const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
};

/** Общий прямоугольник элементов якоря. */
const unionOf = (boxes: readonly Box[]): Box => {
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.left + box.width));
  const bottom = Math.max(...boxes.map((box) => box.top + box.height));
  return { left, top, width: right - left, height: bottom - top };
};

interface StepProps {
  session: LessonSession;
  lesson: LessonModule;
  steps: readonly LessonStep[];
  step: LessonStep;
  onNext: () => void;
  onBack: () => void;
  /** «Пропустить» (и «нет» у `detour`): как «Дальше», но модуль узнаёт о пропуске. */
  onSkip: () => void;
  /** «Сначала сделаем это»: урок из `step.detour`. */
  onDetour: () => void;
}

/** Один шаг: где его элемент. Новый шаг — новый компонент (key). */
function StepView(props: StepProps) {
  const { step, session, onNext } = props;
  const [box, setBox] = useState<Box | null>(null);
  /** Окно, в котором элемент шага (новый проект): карточка встаёт сбоку от него. */
  const [frameBox, setFrameBox] = useState<Box | null>(null);
  const [lost, setLost] = useState(false);
  const first = stepAfter(props.steps, -1, 1) === session.index;

  // Каждый кадр: где элемент и не сдвинулся ли он. Так карточка идёт за панелью, которая
  // раскрывается, и за списком, который прокручивают.
  useEffect(() => {
    if (step.target === undefined) return undefined;
    const target = step.target;
    const started = performance.now();
    const wait = first
      ? FIRST_ANCHOR_WAIT_MS
      : step.optional === true
        ? OPTIONAL_WAIT_MS
        : ANCHOR_WAIT_MS;
    let current: Box | null = null;
    let host: Box | null = null;
    let scrolled = false;
    let frame = 0;
    const tick = () => {
      const elements = findAnchors(target);
      const element = elements[0];
      if (element !== undefined) {
        if (!scrolled) {
          scrolled = true;
          // Несколько элементов — в окно весь их общий прямоугольник, а если не влезает, то
          // его верх.
          elements.at(-1)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        const next = unionOf(elements.map(boxOf));
        if (!sameBox(current, next)) {
          current = next;
          setBox(next);
          setLost(false);
        }
        // Элемент в окне или всплывающей панели: карточка встаёт сбоку от них.
        const frameElement =
          step.inWindow === true
            ? element.closest('[aria-modal="true"]')
            : step.above === true
              ? element.closest('.popover-panel')
              : null;
        const nextHost = frameElement === null ? null : boxOf(frameElement);
        if (!sameBox(host, nextHost)) {
          host = nextHost;
          setFrameBox(nextHost);
        }
      } else {
        if (current !== null) {
          current = null;
          setBox(null);
        }
        if (performance.now() - started > wait) {
          if (step.optional === true) {
            onNext();
            return;
          }
          setLost(true);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [step, first, onNext]);

  if (step.target !== undefined && box === null && !lost) return null;
  return <Spotlight {...props} box={box} frameBox={frameBox} lost={lost} />;
}

/** Подсказка Искры: что делать на шаге, когда человек нажал мимо или Esc. */
type Nudge = 'action' | 'read' | 'escape' | 'choose' | 'press';

function useViewport(): { width: number; height: number; top: number } {
  const measure = () => ({
    width: window.innerWidth,
    height: window.innerHeight,
    top: document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 36,
  });
  const [viewport, setViewport] = useState(measure);
  useEffect(() => {
    const onResize = () => setViewport(measure());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return viewport;
}

function Spotlight(props: StepProps & { box: Box | null; frameBox: Box | null; lost: boolean }) {
  const t = useT();
  const viewport = useViewport();
  const maskId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<SpotFrame | null>(null);
  const readFrame = useCallback(() => frameRef.current, []);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [cardHeight, setCardHeight] = useState(220);
  // Искра прилетает с прошлого шага (или из угла) и улетает на следующий.
  const owner = useIskraSpot({ surface: cardRef, frame: readFrame, expect: lessonRunning });
  // Вырез и обводка плывут с места прошлого шага; первый шаг урока раскрывает их из середины.
  const [from, setFrom] = useState(() =>
    reducedMotion() ? null : (frameFrom(owner) ?? { hole: null, ring: null }),
  );
  const [moving, setMoving] = useState(from !== null);
  useEffect(() => {
    if (from === null) return undefined;
    const frame = requestAnimationFrame(() => setFrom(null));
    return () => cancelAnimationFrame(frame);
  }, [from]);
  useEffect(() => {
    if (!moving) return undefined;
    const timer = setTimeout(() => setMoving(false), MOVE_MS);
    return () => clearTimeout(timer);
  }, [moving]);
  const [nudge, setNudge] = useState<{ kind: Nudge; at: number } | null>(null);
  const { step, session, steps, box } = props;
  // У шага с выбором («Покажи» / «Пропустить») действие не зовут: выбор — кнопками карточки,
  // элемент в вырезе не нажимается. Сделал сам — шаг всё равно засчитается (Runtime).
  const choice = step.detour;
  const action = choice === undefined ? step.action : undefined;
  const required = action?.required === true;
  const last = stepAfter(steps, session.index, 1) === 'end';
  const back = canGoBack(steps, session.index);
  const { position, total } = progressOf(steps, session.index, session.seen);
  const typing = useTyping(step.text);

  const poke = useCallback(
    (kind: Nudge) => setNudge((value) => ({ kind, at: (value?.at ?? 0) + 1 })),
    [],
  );
  // Esc урок не закрывает: Искра говорит, где его прервать.
  useLayer({ active: true, modal: false, onDismiss: () => poke('escape') });

  useEffect(() => {
    if (nudge === null) return undefined;
    const timer = setTimeout(() => setNudge(null), NUDGE_MS);
    return () => clearTimeout(timer);
  }, [nudge]);

  // Вырез — по элементу с отступом, в пределах окна под заголовком.
  const hole =
    box === null
      ? null
      : (() => {
          const left = Math.max(0, box.left - PAD);
          const top = Math.max(viewport.top, box.top - PAD);
          const right = Math.min(viewport.width, box.left + box.width + PAD);
          const bottom = Math.min(viewport.height, box.top + box.height + PAD);
          return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
        })();
  // Обводка — вокруг самого элемента, даже если он в заголовке окна (кнопка Искры), но в
  // пределах окна: таблица строк во всю ширину не уводит её за край. Элемент экрана —
  // обводка под заголовком, а не на нём.
  const ring =
    box === null
      ? null
      : (() => {
          const ceiling = box.top < viewport.top ? RING_INSET : viewport.top + RING_INSET;
          const left = Math.max(RING_INSET, box.left - PAD);
          const top = Math.max(ceiling, box.top - PAD);
          const right = Math.min(viewport.width - RING_INSET, box.left + box.width + PAD);
          const bottom = Math.min(viewport.height - RING_INSET, box.top + box.height + PAD);
          return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
        })();

  // Где был шаг, когда он уйдёт: оттуда поплывёт следующий.
  useLayoutEffect(() => {
    frameRef.current = { hole, ring };
  });
  // Прошлый шаг был без элемента — вырез и обводка раскрываются из своей середины.
  const shownHole = from === null ? hole : (from.hole ?? (hole === null ? null : collapsed(hole)));
  const shownRing = from === null ? ring : (from.ring ?? (ring === null ? null : collapsed(ring)));

  useLayoutEffect(() => {
    const element = cardRef.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => setCardHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Фокус — на «Дальше», если шаг не ждёт действия и человек не печатает в поле.
  useEffect(() => {
    if (action !== undefined) return undefined;
    if (document.activeElement?.closest('input, textarea, [contenteditable="true"]') != null) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => primaryRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [action]);

  // Enter и стрелки листают шаги, пока человек не печатает.
  const { onNext, onBack } = props;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]') != null) return;
      // Стрелка — «Дальше» только у рассказа: выбор и действие ей не пропустить.
      if (event.key === 'ArrowRight' && action === undefined && choice === undefined) {
        event.preventDefault();
        onNext();
      } else if (event.key === 'ArrowLeft' && back) {
        event.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [action, choice, back, onNext, onBack]);

  const card = placeCard(ring, { width: CARD_WIDTH, height: cardHeight }, viewport, props.frameBox);
  const below = viewport.height - viewport.top;
  const cheer = session.cheer;
  let mood: IskraMood = step.mood ?? (action === undefined ? 'idle' : 'wink');
  if (props.lost) mood = 'wow';
  if (nudge !== null) mood = 'wink';
  if (cheer) mood = 'happy';
  const cheers = t.lessons.cheers;
  const cheerLine = cheers[session.index % cheers.length] ?? cheers[0];
  // Клик мимо выреза: подсказка, что делать на этом шаге. Кнопки выхода шага («Отмена» окна)
  // под обложкой работают: нажатие уходит им.
  const block = {
    onPointerDown: (event: { clientX: number; clientY: number }) => {
      if (exitAt(step, event.clientX, event.clientY) !== null) return;
      poke(
        choice !== undefined
          ? 'choose'
          : action === undefined
            ? 'read'
            : required
              ? 'press'
              : 'action',
      );
    },
    onClick: (event: { clientX: number; clientY: number }) => {
      exitAt(step, event.clientX, event.clientY)?.click();
    },
  };

  return createPortal(
    <div
      className="lesson-layer"
      data-moving={moving || undefined}
      data-above={step.above === true || undefined}
    >
      <svg className="lesson-dim" aria-hidden>
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {shownHole !== null && (
              <rect
                className="lesson-hole"
                style={{
                  x: shownHole.left,
                  y: shownHole.top,
                  width: shownHole.width,
                  height: shownHole.height,
                }}
                rx={12}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x={0}
          y={viewport.top}
          width="100%"
          height={below}
          mask={`url(#${maskId})`}
          className="lesson-dim-fill"
        />
      </svg>
      {/* Клики мимо выреза не уходят в программу: урок ведёт по одному элементу. */}
      {hole === null ? (
        <div
          className="lesson-block"
          style={{ left: 0, top: viewport.top, right: 0, bottom: 0 }}
          {...block}
        />
      ) : (
        <>
          <div
            className="lesson-block"
            style={{ left: 0, top: viewport.top, right: 0, height: hole.top - viewport.top }}
            {...block}
          />
          <div
            className="lesson-block"
            style={{ left: 0, top: hole.top + hole.height, right: 0, bottom: 0 }}
            {...block}
          />
          <div
            className="lesson-block"
            style={{ left: 0, top: hole.top, width: hole.left, height: hole.height }}
            {...block}
          />
          <div
            className="lesson-block"
            style={{ left: hole.left + hole.width, top: hole.top, right: 0, height: hole.height }}
            {...block}
          />
        </>
      )}
      {/* Элемент работает только на шаге «ваш ход»: пока Искра рассказывает, случайный клик
          (обложка игры, кнопка панели) не уводит с урока. Поля нового проекта работают всегда. */}
      {hole !== null && action === undefined && step.interactive !== true && (
        <div
          className="lesson-block"
          style={{ left: hole.left, top: hole.top, width: hole.width, height: hole.height }}
          {...block}
        />
      )}
      {shownRing !== null && (
        <div
          className="lesson-ring"
          data-action={action === undefined ? undefined : ''}
          style={shownRing as CSSProperties}
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-label={`${t.lessons.names[props.lesson.id]}: ${step.title}`}
        className="coach mat-popover"
        style={{ left: card.left, top: card.top, width: CARD_WIDTH }}
      >
        <div key={nudge?.at} className={cx('coach-inner', nudge !== null && 'coach-shake')}>
          <div className="coach-head">
            <span className="coach-avatar" data-iskra-avatar>
              <Iskra mood={mood} size={52} className={cheer ? 'iskra-hop' : undefined} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="coach-who">
                <IskraTag />
                <span className="coach-lesson">{t.lessons.names[props.lesson.id]}</span>
              </p>
              <p className="coach-step">{t.lessons.step(position, total)}</p>
            </div>
          </div>
          {cheer && <p className="coach-cheer">{cheerLine}</p>}
          <p className="coach-title">{step.title}</p>
          <p className="coach-text lesson-typed" onClick={typing.finish}>
            {/* Место под всю реплику сразу: карточка не растёт, пока Искра печатает. */}
            <span className="lesson-typed-room" aria-hidden>
              <RichText text={step.text} />
            </span>
            <span className="lesson-typed-live" aria-hidden>
              <RichText text={step.text} count={typing.count} />
            </span>
            <span className="sr-only">{richPlain(step.text, t.titlebar.help)}</span>
          </p>
          {props.lost && <p className="coach-note">{t.lessons.lost}</p>}
          {action !== undefined && (
            <p className="coach-action">
              <span className="coach-pulse" aria-hidden />
              <span>
                <b>{t.lessons.yourTurn}:</b> <RichText text={action.hint} />
              </span>
            </p>
          )}
          {nudge !== null && (
            <p className="coach-nudge" role="status">
              <RichText text={nudgeText(t, nudge.kind, step)} />
            </p>
          )}
          <div className="coach-foot">
            {back && (
              <Button size="sm" variant="ghost" onClick={props.onBack}>
                {t.lessons.back}
              </Button>
            )}
            <span className="flex-1" />
            {choice !== undefined ? (
              // Чего-то не хватает: сначала урок про это — или дальше без него.
              <>
                <Button size="sm" variant="ghost" onClick={props.onSkip}>
                  {choice.skip}
                </Button>
                <Button
                  ref={primaryRef}
                  size="sm"
                  variant="tinted"
                  tone="ai"
                  onClick={props.onDetour}
                >
                  {choice.label}
                </Button>
              </>
            ) : action !== undefined ? (
              <>
                {!required && (
                  <Button size="sm" variant="ghost" onClick={props.onSkip}>
                    {t.lessons.skip}
                  </Button>
                )}
                {action.assist !== undefined && (
                  <Button size="sm" variant="tinted" tone="ai" onClick={action.assist.run}>
                    {action.assist.label}
                  </Button>
                )}
              </>
            ) : (
              <Button ref={primaryRef} size="sm" variant="tinted" tone="ai" onClick={props.onNext}>
                {last ? t.lessons.finish : t.lessons.next}
              </Button>
            )}
          </div>
        </div>
        <div className="coach-progress" aria-hidden>
          <span style={{ width: `${(position / total) * 100}%` }} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
