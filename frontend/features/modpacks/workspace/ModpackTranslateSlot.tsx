// Центр рабочей области экрана сборки — как в редакторе: линии по бокам и кнопка
// «Авто-перевод» (раскрывает панель движков) или пилюля идущего перевода с паузой и остановкой.
// Пилюля — сразу после «Начать» / «Исправить»: пока main готовит задачу (словарь, память) и
// модель не перевела ни строки, в ней «Подготовка…» с бегущей полоской и «Остановить». У
// исправления — «Исправление N %». Перевод сборок — пока только разработчику: у остальных
// остаются линии.
import { Pause, Play, Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { GameId } from '@shared/games';
import type { ModpackSummary } from '@shared/modpacks';
import { toast } from '../../../app/toasts';
import { cx, ICON_SM } from '../../../design/cx';
import { Button } from '../../../design/primitives/Button';
import { IconButton } from '../../../design/primitives/IconButton';
import { Spinner } from '../../../design/primitives/Spinner';
import { useLocale } from '../../../locales/i18n';
import { formatDuration } from '../../../shared/format';
import { useModpackActions } from '../actions';
import { useModpacks } from '../modpacks-store';
import { lessonAnchor } from '../../lessons/anchors';

export function ModpackTranslateSlot(props: {
  gameId: GameId;
  project: ModpackSummary;
  enabled: boolean;
  open: boolean;
  /** Строк в очереди в выбранной области. */
  queued: number;
  onOpen: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t, language } = useLocale();
  const auto = t.editor.auto;
  const actions = useModpackActions(props.gameId);
  const { triggerRef, open, onOpen } = props;
  const job = props.project.job;
  const ws = t.modpacks.ws;
  // Запущен отсюда: пилюля — сразу, ещё до первого прогресса из main.
  const start = useModpacks(props.gameId).starts[props.project.id];
  const active = job !== null || start !== undefined;
  // Подготовка: задачи ещё нет или модель не перевела ни строки (загружается).
  const preparing = job === null ? start !== undefined : job.done === 0 && !job.paused;
  // «Вырастание» — только при смене кнопка ↔ пилюля, не при открытии экрана.
  const [morphed, setMorphed] = useState(false);
  const wasRunning = useRef(active);
  useEffect(() => {
    if (wasRunning.current !== active) setMorphed(true);
    wasRunning.current = active;
  }, [active]);

  const state = active ? 'running' : open ? 'open' : 'idle';
  const percent = job !== null && job.total > 0 ? Math.floor((job.done / job.total) * 100) : 0;
  const running = start?.mode === 'repair' ? ws.repair.running : auto.running;
  return (
    <div
      className="atp-slot"
      data-state={state}
      data-paused={job?.paused === true || undefined}
      {...lessonAnchor('modpack.auto')}
    >
      <span className="ai-line" aria-hidden />
      {active ? (
        <div
          key="pill"
          className={cx('ai-run', morphed && 'atp-grow')}
          data-paused={job?.paused === true || undefined}
          data-preparing={preparing || undefined}
          role="status"
          aria-live="polite"
          title={
            preparing || job === null
              ? ws.preparing.hint
              : job.etaSec === null
                ? auto.progressTitle(job.done, job.total)
                : `${auto.progressTitle(job.done, job.total)} · ${t.modpacks.eta(formatDuration(job.etaSec, language))}`
          }
        >
          {preparing ? (
            <Spinner size={14} className="flex-none" />
          ) : (
            <Sparkles {...ICON_SM} className="flex-none" />
          )}
          <span className="min-w-0 flex-1 truncate pl-1.5 text-label font-semibold tabular-nums">
            {/* Пилюля узкая: с оценкой времени — только процент и сколько осталось. */}
            {preparing || job === null
              ? ws.preparing.label
              : job.paused
                ? auto.paused(percent)
                : job.etaSec === null
                  ? running(percent)
                  : `${percent} % · ${formatDuration(job.etaSec, language)}`}
          </span>
          {props.enabled && (
            <>
              {/* Пауза — когда задача уже есть; остановить можно и во время подготовки. */}
              {job !== null && (
                <IconButton
                  size="sm"
                  label={job.paused ? auto.resume : auto.pause}
                  icon={job.paused ? <Play {...ICON_SM} /> : <Pause {...ICON_SM} />}
                  onClick={() =>
                    void (job.paused
                      ? actions.resume(props.project.id)
                      : actions.pause(props.project.id))
                  }
                />
              )}
              <IconButton
                size="sm"
                label={auto.stop}
                icon={<Square {...ICON_SM} />}
                onClick={() => void actions.stop(props.project.id)}
              />
            </>
          )}
          <span
            className="ai-run-bar"
            style={preparing ? undefined : { width: `${percent}%` }}
            aria-hidden
          />
        </div>
      ) : props.enabled ? (
        <Button
          key="button"
          ref={triggerRef}
          variant="tinted"
          tone="ai"
          className={cx('atp-trigger relative isolate h-11 flex-none px-6', morphed && 'atp-grow')}
          icon={<Sparkles {...ICON_SM} />}
          aria-expanded={open}
          tabIndex={open ? -1 : undefined}
          onClick={() => {
            if (props.queued === 0) toast({ tone: 'info', title: t.modpacks.nothing });
            else onOpen();
          }}
        >
          <span className="editor-frost" aria-hidden />
          {t.editor.autoTranslate}
        </Button>
      ) : null}
      <span className="ai-line" data-side="right" aria-hidden />
    </div>
  );
}
