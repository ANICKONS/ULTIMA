// Искра в углу окна, без затемнения: предлагает урок на новом экране (в хабе — знакомство),
// зовёт вернуться к уроку на паузе и поздравляет с пройденным уроком. Отказались от помощи
// («Не сейчас», «Позже») — Искра улетает в свой значок в заголовке (HomePeek).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { GameDescriptor, GameId } from '@shared/games';
import { useSettings } from '../../app/settings';
import { Button } from '../../design/primitives/Button';
import { Iskra, type IskraMood } from '../../design/primitives/Iskra';
import { useT } from '../../locales/i18n';
import { findAnchor } from './anchors';
import { useDescriptor, useLessonDeps } from './hooks';
import {
  closeLesson,
  declineOffer,
  heldLesson,
  lessonStore,
  requestOf,
  resumeHeld,
  sendIskraHome,
  useLessons,
  type LessonSession,
} from './lesson-store';
import {
  courseDone,
  LESSONS,
  lessonAvailable,
  lessonDone,
  nextLesson,
  offerDeclined,
} from './registry';
import {
  blockOf,
  goToScreen,
  SCREEN_READY,
  startLesson,
  type Here,
  type LessonDeps,
} from './screens';
import { IskraTag } from './IskraTag';
import { richPlain } from './rich-text';
import { RichText } from './RichText';
import type { LessonId, LessonModule, LessonScreen } from './types';
import { useIskraSpot } from './use-iskra-spot';
import { useTyping } from './use-typing';

/** Предложение появляется, когда экран открыт и не меняется столько времени. */
const OFFER_SETTLE_MS = 900;

/** Урок начинается или идёт: Искра из угла летит к его карточке. */
const lessonPending = (): boolean => {
  const state = lessonStore.get();
  return state.session !== null || requestOf(state) !== null;
};

function Dock(props: {
  label: string;
  mood: IskraMood;
  text: string;
  /** Искры вокруг: урок пройден. */
  sparkle?: boolean;
  children?: ReactNode;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  // Сюда Искра прилетает с карточки шага, отсюда — к первому шагу урока.
  useIskraSpot({ surface: root, expect: lessonPending });
  const typing = useTyping(props.text);
  return createPortal(
    <div ref={root} className="iskra-dock" role="dialog" aria-label={props.label}>
      <div className="iskra-dock-bubble mat-popover">
        <IskraTag />
        <p className="iskra-dock-text lesson-typed" onClick={typing.finish}>
          <span className="lesson-typed-room" aria-hidden>
            <RichText text={props.text} />
          </span>
          <span className="lesson-typed-live" aria-hidden>
            <RichText text={props.text} count={typing.count} />
          </span>
          <span className="sr-only">{richPlain(props.text, t.titlebar.help)}</span>
        </p>
        {props.children !== undefined && <div className="iskra-dock-actions">{props.children}</div>}
      </div>
      <div className="iskra-dock-avatar" data-iskra-avatar>
        <Iskra
          mood={props.mood}
          size={88}
          className={props.sparkle === true ? 'iskra-hop' : undefined}
        />
        {props.sparkle === true && <Sparks />}
      </div>
    </div>,
    document.body,
  );
}

function Sparks() {
  return (
    <span className="iskra-sparks" aria-hidden>
      {Array.from({ length: 12 }, (_, index) => (
        <i key={index} style={{ '--a': `${index * 30}deg`, '--d': `${index * 25}ms` } as never} />
      ))}
    </span>
  );
}

/** Урок, который Искра предложит на этом экране: впервые здесь, не пройден, не отказались. */
function offerFor(
  here: Here,
  descriptor: GameDescriptor | null,
  done: (lesson: LessonModule) => boolean,
): LessonModule | null {
  return (
    LESSONS.find(
      (lesson) =>
        lesson.offer &&
        lesson.screen === here.screen &&
        (lesson.scope === 'app') === (here.gameId === null) &&
        lessonAvailable(lesson, descriptor) &&
        !done(lesson),
    ) ?? null
  );
}

export function OfferDock(props: { here: Here; hidden: boolean }) {
  const t = useT();
  const settings = useSettings();
  const descriptor = useDescriptor(props.here.gameId);
  const lesson = settings.onboarding.tourOffers
    ? offerFor(
        props.here,
        descriptor,
        (item) => lessonDone(settings, item.id) || offerDeclined(settings, item.id),
      )
    : null;
  const screen = props.here.screen;
  const [ready, setReady] = useState(false);
  // «Не сейчас»: предложение уходит сразу, не дожидаясь настроек, — Искра летит домой.
  const [declined, setDeclined] = useState(false);

  // Экран открыт и успокоился (анимации появления прошли) — можно предлагать.
  useEffect(() => {
    if (lesson === null) return undefined;
    let since: number | null = null;
    let frame = 0;
    const tick = () => {
      if (findAnchor(SCREEN_READY[screen]) === null) since = null;
      else {
        since ??= performance.now();
        if (performance.now() - since > OFFER_SETTLE_MS) {
          setReady(true);
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [lesson, screen]);

  if (lesson === null || !ready || props.hidden || declined) return null;
  return (
    <Dock
      label={t.lessons.names[lesson.id]}
      mood={lesson.id === 'intro' ? 'happy' : 'idle'}
      text={t.lessons.offers[lesson.id as keyof typeof t.lessons.offers]}
    >
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setDeclined(true);
          declineOffer(lesson.id);
          sendIskraHome();
        }}
      >
        {t.lessons.offer.later}
      </Button>
      <Button
        size="sm"
        variant="tinted"
        tone="ai"
        onClick={() => startLesson(lesson.id, props.here.gameId, null)}
      >
        {t.lessons.offer.show}
      </Button>
    </Dock>
  );
}

/** Человек ушёл с экрана урока: урок ждёт, Искра зовёт вернуться. */
export function PausedDock(props: {
  session: LessonSession;
  lesson: LessonModule;
  screen: LessonScreen;
}) {
  const t = useT();
  const { session } = props;
  return (
    <Dock
      label={t.lessons.names[props.lesson.id]}
      mood="wink"
      text={t.lessons.paused.text(t.lessons.names[props.lesson.id])}
    >
      <Button
        size="sm"
        variant="tinted"
        tone="ai"
        onClick={() => goToScreen(props.screen, session.gameId, session.place)}
      >
        {t.lessons.paused.back}
      </Button>
    </Dock>
  );
}

/** Урок пройден: Искра радуется и предлагает следующий урок курса. */
export function CompleteDock(props: { session: LessonSession; lesson: LessonModule; here: Here }) {
  // Знакомство заканчивается выбором игры: следующий урок — уже по ней.
  const gameId = props.session.gameId ?? props.here.gameId;
  const descriptor = useDescriptor(gameId);
  if (!props.session.finished) return <LaterBody lesson={props.lesson} />;
  if (gameId === null || descriptor === null) {
    return <CompleteBody lesson={props.lesson} gameId={null} descriptor={null} deps={null} />;
  }
  return <GameComplete lesson={props.lesson} gameId={gameId} descriptor={descriptor} />;
}

/**
 * Урок кончился, а главное не сделано (мод не открыли, гость не вошёл): он не засчитан. Искра
 * не поздравляет, а говорит, что урок ждёт; шёл ради другого — «Вернуться» к тому.
 */
function LaterBody(props: { lesson: LessonModule }) {
  const t = useT();
  const name = t.lessons.names[props.lesson.id];
  const held = useLessons(heldLesson);
  const text =
    held === null
      ? t.lessons.complete.unfinished(name)
      : `${t.lessons.complete.unfinished(name)} ${t.lessons.complete.backTo(t.lessons.names[held.session.id])}`;
  return (
    <Dock label={name} mood="wink" text={text}>
      {held === null ? (
        <Button
          size="sm"
          variant="tinted"
          tone="ai"
          onClick={() => {
            closeLesson();
            sendIskraHome();
          }}
        >
          {t.lessons.complete.ok}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            closeLesson();
            sendIskraHome();
          }}
        >
          {t.lessons.complete.postpone}
        </Button>
      )}
      {held !== null && (
        <Button
          size="sm"
          variant="tinted"
          tone="ai"
          onClick={() => {
            const resumed = resumeHeld();
            if (resumed !== null) goToScreen(resumed.screen, resumed.gameId, resumed.place);
          }}
        >
          {t.lessons.complete.back}
        </Button>
      )}
    </Dock>
  );
}

function GameComplete(props: { lesson: LessonModule; gameId: GameId; descriptor: GameDescriptor }) {
  // Сборки в курс не входят: последняя сборка для следующего урока не нужна.
  const deps = useLessonDeps(props.gameId, props.descriptor, null);
  return <CompleteBody {...props} deps={deps} />;
}

function CompleteBody(props: {
  lesson: LessonModule;
  gameId: GameId | null;
  descriptor: GameDescriptor | null;
  deps: LessonDeps | null;
}) {
  const t = useT();
  const settings = useSettings();
  const { gameId, deps } = props;
  const name = t.lessons.names[props.lesson.id];
  // Этот урок уже пройден, даже если отметка ещё не дошла до настроек.
  const done = (id: LessonId) => id === props.lesson.id || lessonDone(settings, id);
  const following = nextLesson(props.lesson.id, props.descriptor, done);
  // Следующий урок, который сейчас не начать (нет инструментов), не предлагаем.
  const next = following !== null && blockOf(following, deps) === null ? following : null;
  const finished = props.lesson.group === 'first' && courseDone(props.descriptor, done);
  // Урок шёл ради другого (там чего-то не хватало): теперь — обратно к нему.
  const held = useLessons(heldLesson);
  if (held !== null) {
    const heldName = t.lessons.names[held.session.id];
    return (
      <Dock
        label={name}
        mood="happy"
        text={`${t.lessons.complete.title(name)} ${t.lessons.complete.backTo(heldName)}`}
        sparkle
      >
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            closeLesson();
            sendIskraHome();
          }}
        >
          {t.lessons.complete.postpone}
        </Button>
        <Button
          size="sm"
          variant="tinted"
          tone="ai"
          onClick={() => {
            const resumed = resumeHeld();
            if (resumed !== null) goToScreen(resumed.screen, resumed.gameId, resumed.place);
          }}
        >
          {t.lessons.complete.back}
        </Button>
      </Dock>
    );
  }
  const text = [
    t.lessons.complete.title(name),
    next !== null
      ? t.lessons.complete.next(t.lessons.names[next.id], t.lessons.hints[next.id])
      : finished
        ? t.lessons.complete.courseDone
        : t.lessons.complete.later,
  ].join(' ');

  // «Позже» («Готово») после поздравления: следующий урок на этом экране сам уже не
  // предлагается, Искра улетает в свой значок.
  const finish = () => {
    if (next !== null) declineOffer(next.id);
    closeLesson();
    sendIskraHome();
  };

  return (
    <Dock label={name} mood="happy" text={text} sparkle>
      <Button size="sm" variant="ghost" onClick={finish}>
        {next === null ? t.lessons.complete.done : t.lessons.complete.postpone}
      </Button>
      {next !== null && (
        <Button
          size="sm"
          variant="tinted"
          tone="ai"
          onClick={() => startLesson(next.id, gameId, deps)}
        >
          {t.lessons.complete.nextButton}
        </Button>
      )}
    </Dock>
  );
}
