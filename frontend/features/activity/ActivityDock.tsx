// Панельки скачиваний и установок в левом нижнем углу (справа внизу живёт Искра, справа
// вверху — тосты). Панелька видна, пока место задачи не на экране: ушли из «Локального ИИ» —
// появилась, вернулись — ушла. Нажатие ведёт туда, где задачу видно целиком и можно отменить.
// Кончилась успешно вдали от своего места — «Готово» с галочкой, через 3 с панелька уходит.
import { ArrowUpRight, Check, Cpu, Puzzle, Sparkles, Wrench, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { LOCAL_MODELS } from '@shared/ai';
import { gamesStore } from '../../app/games';
import { navigationStore, openGame } from '../../app/navigation';
import { closeSettings, openSettings, uiStore } from '../../app/ui';
import { useLocale } from '../../locales/i18n';
import type { Messages } from '../../locales/ru';
import { formatBytes } from '../../shared/format';
import { useStore } from '../../shared/store';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import {
  activityFraction,
  placeOf,
  useActivities,
  useSubjectVisible,
  type Activity,
  type ActivityPlace,
  type ActivitySubject,
} from './activity-store';

export function ActivityDock() {
  const { t } = useLocale();
  const items = useActivities();
  if (items.length === 0) return null;
  return (
    <div className="activity-dock" role="region" aria-label={t.activity.region}>
      {items.map((item) => (
        <ActivityCard key={item.id} activity={item} />
      ))}
    </div>
  );
}

/** Туда, где задачу видно: вкладка настроек или панель интеграции на экране игры. */
function goTo(place: ActivityPlace, origin: HTMLElement): void {
  if (place.kind === 'settings') {
    openSettings(place.page, origin);
    return;
  }
  if (uiStore.get().settings.open) closeSettings();
  requestIntegrationPanel(place.focus);
  const route = navigationStore.get().route;
  // Уже на экране этой игры — панель откроет её кнопка; иначе — после перехода.
  if (route.name !== 'game' || route.gameId !== place.gameId) openGame(place.gameId, 'projects');
}

interface SubjectView {
  name: string;
  icon: LucideIcon;
  tone: string;
  /** Куда ведёт нажатие — для экранного диктора. */
  where: string;
}

function useSubject(subject: ActivitySubject, t: Messages): SubjectView {
  const gameId = subject.kind === 'tool' || subject.kind === 'component' ? subject.gameId : null;
  const game = useStore(gamesStore, (games) =>
    gameId === null ? undefined : games.find((item) => item.descriptor.id === gameId),
  );
  const aiPlace = t.activity.openSettings(t.settings.nav.ai);
  switch (subject.kind) {
    case 'ollama':
      return { name: 'Ollama', icon: Cpu, tone: 'var(--ai)', where: aiPlace };
    case 'model':
      return {
        name: LOCAL_MODELS.find((model) => model.id === subject.modelId)?.name ?? subject.modelId,
        icon: Sparkles,
        tone: 'var(--ai)',
        where: aiPlace,
      };
    case 'tool':
    case 'component': {
      const descriptor = game?.descriptor;
      const id = subject.kind === 'tool' ? subject.toolId : subject.componentId;
      const list = subject.kind === 'tool' ? descriptor?.tools : descriptor?.components;
      return {
        name: list?.find((item) => item.id === id)?.name ?? id,
        icon: subject.kind === 'tool' ? Wrench : Puzzle,
        tone: 'var(--info)',
        where: t.activity.openIntegration(descriptor?.name ?? ''),
      };
    }
  }
}

function ActivityCard({ activity }: { activity: Activity }) {
  const { t, language } = useLocale();
  const place = placeOf(activity.subject);
  const atPlace = useSubjectVisible(activity.subject);
  const view = useSubject(activity.subject, t);
  const shown = !atPlace && !activity.closing;
  // Первые два кадра — исходное положение, чтобы появление было переходом.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  const state = !shown ? 'exit' : entered ? 'open' : 'enter';

  const done = activity.state === 'done';
  const fraction = activityFraction(activity);
  const percent = fraction === null ? null : Math.floor(fraction * 100);
  const phase = done
    ? activity.subject.kind === 'ollama'
      ? t.activity.doneOllama
      : activity.subject.kind === 'model'
        ? t.activity.doneModel
        : t.activity.done
    : activity.phase === null || activity.phase === ''
      ? t.activity.preparing
      : (t.activity.phases[activity.phase] ?? t.activity.preparing);
  const bytes =
    !done && activity.phase === 'download' && activity.total > 0
      ? t.activity.of(formatBytes(activity.done, language), formatBytes(activity.total, language))
      : null;
  const Icon = view.icon;

  return (
    <div
      className="activity"
      data-state={state}
      data-done={done || undefined}
      inert={!shown}
      aria-hidden={!shown || undefined}
    >
      <div className="activity-clip">
        <button
          type="button"
          className="activity-card mat-popover"
          style={{ '--tone': done ? 'var(--success)' : view.tone } as CSSProperties}
          aria-label={`${view.name}: ${phase}${percent === null || done ? '' : ` ${percent} %`}. ${view.where}`}
          onClick={(event) => goTo(place, event.currentTarget)}
        >
          <span className="activity-glow" aria-hidden />
          <span className="activity-icon" aria-hidden>
            <Icon className="activity-icon-main" size={17} strokeWidth={1.8} />
            <Check className="activity-icon-done" size={17} strokeWidth={2.4} />
            <span className="activity-burst" />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <span className="block truncate text-body font-semibold text-fg">{view.name}</span>
            <span className="activity-phase block truncate text-caption">
              {phase}
              {bytes !== null && <span className="text-fg-3"> · {bytes}</span>}
            </span>
          </span>
          <span className="activity-side" aria-hidden>
            {percent !== null && !done && <span className="activity-percent">{percent} %</span>}
            <ArrowUpRight className="activity-go" size={15} strokeWidth={2} />
          </span>
          {/* Новая фаза — новая полоса: доля не ползёт назад со 100 % скачивания к 0 % распаковки. */}
          <span
            key={activity.phase ?? ''}
            className="activity-track"
            data-running={fraction === null || undefined}
            aria-hidden
          >
            <span className="activity-fill" style={{ width: `${(fraction ?? 0) * 100}%` }} />
          </span>
        </button>
      </div>
    </div>
  );
}
