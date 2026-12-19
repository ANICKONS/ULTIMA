// «?» в заголовке окна — дом Искры: идущий урок (продолжить или прервать), курс «Первый
// перевод» по открытой игре (в хабе — по последней) с прогрессом, остальные уроки и пробный мод.
// Любой урок проходится заново кнопкой «Ещё раз» в его строке.
import { Check, FlaskConical, Play } from 'lucide-react';
import { useRef, useState } from 'react';
import type { GameDescriptor, GameId } from '@shared/games';
import { useGame } from '../../app/games';
import { useRoute } from '../../app/navigation';
import { updateSettings, useSettings } from '../../app/settings';
import { cx, ICON_SM } from '../../design/cx';
import { Popover } from '../../design/layers/Popover';
import { Button } from '../../design/primitives/Button';
import { Switch } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Iskra } from '../../design/primitives/Iskra';
import { useT } from '../../locales/i18n';
import { useModpacks } from '../modpacks/modpacks-store';
import { lessonAnchor } from './anchors';
import { useLessonDeps } from './hooks';
import { abortLesson, heldLesson, useLessons, type LessonSession } from './lesson-store';
import { lessonDone, lessonsOf } from './registry';
import { blockOf, goToScreen, startLesson, type LessonBlock, type LessonDeps } from './screens';
import type { LessonGroup, LessonModule } from './types';

export function HelpButton() {
  const t = useT();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const teaching = useLessons((state) => state.session?.phase === 'run');
  return (
    <>
      <IconButton
        ref={anchor}
        size="sm"
        label={t.titlebar.help}
        icon={
          <span className="help-iskra">
            <Iskra size={20} bare mood={teaching ? 'think' : 'idle'} />
          </span>
        }
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        {...lessonAnchor('help')}
      />
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={404}>
        <LessonCenter onClose={() => setOpen(false)} />
      </Popover>
    </>
  );
}

function LessonCenter(props: { onClose: () => void }) {
  const t = useT();
  const route = useRoute();
  const settings = useSettings();
  const session = useLessons((state) => state.session);
  const gameId = route.name === 'hub' ? settings.onboarding.lastGameId : route.gameId;
  const running = session !== null && session.phase === 'run' ? session : null;
  return (
    <div className="flex max-h-[min(640px,calc(100vh-80px))] min-h-0 flex-col">
      <header className="help-head">
        <Iskra size={52} mood={running !== null ? 'think' : 'happy'} />
        <div className="min-w-0 flex-1">
          <p className="text-title font-semibold text-fg">{t.lessons.center.hello}</p>
          <p className="mt-0.5 text-label text-fg-3">{t.lessons.center.helloText}</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        {running !== null && <ActiveLesson session={running} onClose={props.onClose} />}
        {gameId === null ? (
          <>
            <Group
              group="basics"
              descriptor={null}
              deps={null}
              gameId={null}
              onClose={props.onClose}
            />
            <p className="mt-3 text-label text-fg-3">{t.lessons.center.chooseGame}</p>
          </>
        ) : (
          <GameLessonsFor gameId={gameId} onClose={props.onClose} />
        )}
      </div>
      <footer className="flex items-center gap-3 border-t border-line-subtle px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-label font-medium text-fg-2">{t.lessons.center.offers}</p>
          <p className="text-caption text-fg-4">{t.lessons.center.offersHint}</p>
        </div>
        <Switch
          label={t.lessons.center.offers}
          checked={settings.onboarding.tourOffers}
          onChange={(tourOffers) =>
            void updateSettings({ onboarding: { tourOffers } }).catch(() => undefined)
          }
        />
      </footer>
    </div>
  );
}

/** Идущий урок: вернуться к нему или прервать. Прервать урок можно только здесь. */
function ActiveLesson(props: { session: LessonSession; onClose: () => void }) {
  const t = useT();
  const { session } = props;
  const name = t.lessons.names[session.id];
  // Этот урок идёт ради другого: после него вернёмся туда.
  const held = useLessons(heldLesson);
  return (
    <section className="help-active">
      <div className="flex items-center gap-2.5">
        <span className="help-active-pulse" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="caps truncate text-fg-3">{t.lessons.center.running}</p>
          <p className="mt-0.5 truncate text-label text-fg-3">
            <span className="font-semibold text-fg">{name}</span> ·{' '}
            {t.lessons.step(session.progress.position, session.progress.total)}
          </p>
          {held !== null && (
            <p className="mt-0.5 truncate text-caption text-fg-4">
              {t.lessons.center.thenBack(t.lessons.names[held.session.id])}
            </p>
          )}
        </div>
      </div>
      <div className="mt-2.5 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={abortLesson}>
          {t.lessons.center.abort}
        </Button>
        <Button
          size="sm"
          variant="tinted"
          tone="ai"
          onClick={() => {
            props.onClose();
            goToScreen(session.screen, session.gameId, session.place);
          }}
        >
          {t.lessons.center.resume}
        </Button>
      </div>
    </section>
  );
}

/** У игры со сборками «?» знает последнюю сборку: на ней идёт урок по экрану сборки. */
function GameLessonsFor(props: { gameId: GameId; onClose: () => void }) {
  const { descriptor } = useGame(props.gameId);
  return descriptor.features.modpacks ? (
    <GameLessonsWithModpacks {...props} descriptor={descriptor} />
  ) : (
    <GameLessons {...props} descriptor={descriptor} latestModpack={null} />
  );
}

function GameLessonsWithModpacks(props: {
  gameId: GameId;
  descriptor: GameDescriptor;
  onClose: () => void;
}) {
  const projects = useModpacks(props.gameId).projects ?? [];
  const latest = [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return <GameLessons {...props} latestModpack={latest?.id ?? null} />;
}

function GameLessons(props: {
  gameId: GameId;
  descriptor: GameDescriptor;
  latestModpack: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const { gameId, descriptor } = props;
  const deps = useLessonDeps(gameId, descriptor, props.latestModpack);
  const settings = useSettings();
  const course = lessonsOf('first', descriptor);
  const done = course.filter((lesson) => lessonDone(settings, lesson.id)).length;
  const next = course.find((lesson) => !lessonDone(settings, lesson.id)) ?? null;
  const shared = { descriptor, deps, gameId, onClose: props.onClose };
  return (
    <>
      <section className="mt-3">
        <div className="flex items-baseline justify-between gap-3">
          <h4 className="caps text-fg-3">
            {t.lessons.center.course} · {descriptor.name}
          </h4>
          <span className="text-caption text-fg-3 tabular-nums">
            {t.lessons.center.courseProgress(done, course.length)}
          </span>
        </div>
        <div className="help-progress mt-2" aria-hidden>
          <span style={{ width: `${(done / Math.max(1, course.length)) * 100}%` }} />
        </div>
        {next === null && (
          <p className="mt-2 text-label text-fg-2">{t.lessons.center.courseDone}</p>
        )}
        <ol className="mt-1.5">
          {course.map((lesson, index) => (
            <li key={lesson.id}>
              <LessonRow
                lesson={lesson}
                number={index + 1}
                next={next?.id === lesson.id}
                block={blockOf(lesson, deps)}
                {...shared}
              />
            </li>
          ))}
        </ol>
      </section>
      <Group group="basics" {...shared} />
      <Group group="modpacks" {...shared} />
      <Group group="extras" {...shared} />
      {deps.openSample !== null && (
        <section className="mt-3 border-t border-line-subtle pt-3">
          <div className="lesson-row">
            <span className="lesson-mark">
              <FlaskConical {...ICON_SM} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-label font-medium text-fg">
                {t.lessons.center.sample}
              </span>
              <span className="block truncate text-caption text-fg-3">
                {t.lessons.center.sampleText}
              </span>
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                props.onClose();
                deps.openSample?.();
              }}
            >
              {t.lessons.center.sampleOpen}
            </Button>
          </div>
        </section>
      )}
    </>
  );
}

function Group(props: {
  group: Exclude<LessonGroup, 'first'>;
  descriptor: GameDescriptor | null;
  deps: LessonDeps | null;
  gameId: GameId | null;
  onClose: () => void;
}) {
  const t = useT();
  const lessons = lessonsOf(props.group, props.descriptor);
  if (lessons.length === 0) return null;
  return (
    <section className="mt-3">
      <h4 className="caps text-fg-3">{t.lessons.center.groups[props.group]}</h4>
      <ul className="mt-1.5">
        {lessons.map((lesson) => (
          <li key={lesson.id}>
            <LessonRow
              lesson={lesson}
              next={false}
              block={blockOf(lesson, props.deps)}
              descriptor={props.descriptor}
              deps={props.deps}
              gameId={props.gameId}
              onClose={props.onClose}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function LessonRow(props: {
  lesson: LessonModule;
  /** Номер в курсе. */
  number?: number;
  /** Следующий урок курса: кнопка заметнее. */
  next: boolean;
  block: LessonBlock;
  descriptor: GameDescriptor | null;
  deps: LessonDeps | null;
  gameId: GameId | null;
  onClose: () => void;
}) {
  const t = useT();
  const settings = useSettings();
  const { lesson } = props;
  const done = lessonDone(settings, lesson.id);
  const blocked = props.block !== null;
  const hint =
    props.block !== null
      ? t.lessons.center.blocked[props.block]
      : `${t.lessons.hints[lesson.id]} · ${t.lessons.center.minutes(lesson.minutes)}`;
  const label = done
    ? t.lessons.center.again
    : props.next
      ? t.lessons.center.start
      : t.lessons.center.take;
  return (
    <div
      className={cx('lesson-row', props.next && 'lesson-row-next')}
      data-done={done || undefined}
    >
      <span className="lesson-mark">
        {done ? (
          <Check size={13} strokeWidth={2.4} />
        ) : props.number !== undefined ? (
          props.number
        ) : (
          <Play size={12} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-label font-medium text-fg">
          {t.lessons.names[lesson.id]}
        </span>
        <span className="block truncate text-caption text-fg-3">{hint}</span>
      </span>
      <Button
        size="sm"
        variant={props.next ? 'tinted' : 'ghost'}
        tone={props.next ? 'ai' : 'neutral'}
        disabled={blocked}
        onClick={() => {
          props.onClose();
          startLesson(lesson.id, props.gameId, props.deps);
        }}
      >
        {label}
      </Button>
    </div>
  );
}
