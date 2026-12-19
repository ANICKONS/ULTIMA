// Кнопка «Интеграция с игрой» в шапке игры — стеклянный сквиркл со значком и точкой
// статуса (как сквирклы 1.x). При наведении выезжает карточка с кратким статусом,
// по клику из кнопки раскрывается вся панель. Если инструментов не хватает, точка
// пульсирует, а кнопка светится красным.
import { Blocks, MousePointerClick } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  integrationHealth,
  type GameDescriptor,
  type GameId,
  type IntegrationStatus,
} from '@shared/games';
import { useGame } from '../../app/games';
import { cx } from '../../design/cx';
import { Popover } from '../../design/layers/Popover';
import { StatusDot } from '../../design/primitives/Controls';
import { GlassLayers } from '../../design/primitives/GlassLayers';
import { useT } from '../../locales/i18n';
import type { Messages } from '../../locales/ru';
import { createStore } from '../../shared/store';
import { HEALTH_TONE } from './health';
import { useIntegration } from './integration-store';
import { IntegrationPanel, type IntegrationFocus } from './IntegrationPanel';
import { lessonAnchor } from '../lessons/anchors';

/**
 * Просьба открыть панель интеграции (из карточки подготовки, словаря, ошибки TOOL_MISSING).
 * `focus` — к чему прокрутить и что подсветить: папка игры или нужный инструмент.
 */
const requestStore = createStore<{ at: number; time: number; focus: IntegrationFocus | null }>({
  at: 0,
  time: 0,
  focus: null,
});
/** Просьба ждёт кнопку столько: из редактора панель открывается уже на экране игры. */
const REQUEST_WAIT_MS = 4_000;
/** Последняя выполненная просьба — общая для всех кнопок (экран игры монтируется заново). */
let handledRequest = 0;
export function requestIntegrationPanel(focus: IntegrationFocus | null = null): void {
  requestStore.set((value) => ({ at: value.at + 1, time: Date.now(), focus }));
}
/** Закрыть панель: урок «Инструменты игры» кончился, панель больше не нужна. */
const closeStore = createStore(0);
export function closeIntegrationPanel(): void {
  closeStore.set((value) => value + 1);
}

/** Невыполненная свежая просьба. */
function pendingRequest(): { to: IntegrationFocus | null; at: number } | null {
  const request = requestStore.get();
  if (request.at === handledRequest || Date.now() - request.time > REQUEST_WAIT_MS) return null;
  return { to: request.focus, at: request.at };
}

/** Одна строка о том, что сейчас с интеграцией. */
function summarize(status: IntegrationStatus, descriptor: GameDescriptor, t: Messages): string {
  const named = (states: readonly string[]) =>
    descriptor.tools
      .filter((tool) => {
        const state = status.tools.find((item) => item.id === tool.id)?.state ?? 'missing';
        return tool.requiredFor !== 'optional' && states.includes(state);
      })
      .map((tool) => tool.name)
      .join(', ');
  const missing = named(['missing', 'corrupt']);
  if (missing !== '') return t.integration.summaryMissing(missing);
  const outdated = named(['update']);
  if (outdated !== '') return t.integration.summaryUpdate(outdated);
  if (status.gamePath === null || !status.gamePath.valid) return t.integration.summaryNoPath;
  const notInGame = descriptor.components
    .filter((component) => {
      const state = status.components.find((item) => item.id === component.id)?.state;
      return state !== undefined && state !== 'installed';
    })
    .map((component) => component.name)
    .join(', ');
  if (notInGame !== '') return t.integration.summaryComponent(notInGame);
  return t.integration.summaryReady;
}

const GLOW = {
  blocked: 'shadow-[0_0_0_1px_rgb(var(--danger)/0.45),0_0_30px_-4px_rgb(var(--danger)/0.8)]',
  attention: 'shadow-[0_0_0_1px_rgb(var(--warning)/0.35),0_0_28px_-6px_rgb(var(--warning)/0.6)]',
  ready: '',
} as const;

export function IntegrationButton({ gameId }: { gameId: GameId }) {
  const t = useT();
  const { descriptor } = useGame(gameId);
  const entry = useIntegration(gameId);
  const anchor = useRef<HTMLButtonElement>(null);
  // Просьба пришла, пока кнопки не было (из редактора — на экран игры): панель открыта сразу.
  const [initial] = useState(pendingRequest);
  const [open, setOpen] = useState(initial !== null);
  const [focus, setFocus] = useState(initial);
  // Панель только что закрыли, а курсор или фокус ещё на кнопке: подсказка молчит,
  // пока курсор не уйдёт с кнопки (или кнопка не потеряет фокус).
  const [hintMuted, setHintMuted] = useState(false);
  const [shake, setShake] = useState(initial !== null);

  useEffect(() => {
    if (initial !== null) handledRequest = initial.at;
    return requestStore.subscribe(() => {
      const request = pendingRequest();
      if (request === null) return;
      handledRequest = request.at;
      setOpen(true);
      setFocus(request);
      setShake(true);
    });
  }, [initial]);

  useEffect(() => closeStore.subscribe(() => setOpen(false)), []);

  useEffect(() => {
    if (!shake) return undefined;
    const timer = setTimeout(() => setShake(false), 500);
    return () => clearTimeout(timer);
  }, [shake]);

  const status = entry.status;
  const health = status === null ? null : integrationHealth(status, descriptor);
  const tone = health === null ? 'neutral' : HEALTH_TONE[health];
  const headline = health === null ? t.health.checking : t.health[health];

  const close = () => {
    const button = anchor.current;
    setHintMuted(
      button !== null && (button.matches(':hover') || document.activeElement === button),
    );
    setOpen(false);
  };

  return (
    <div
      className="hover-card-host relative"
      data-quiet={open || hintMuted ? '' : undefined}
      {...lessonAnchor('game.integration')}
    >
      <button
        ref={anchor}
        type="button"
        aria-label={`${t.integration.title}: ${headline}`}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        onPointerLeave={() => setHintMuted(false)}
        onBlur={() => setHintMuted(false)}
        className={cx(
          'chip-glass group grid size-11 place-items-center rounded-[14px] text-fg-2 transition-[color,box-shadow] duration-300 hover:text-fg',
          health !== null && GLOW[health],
          shake && 'animate-shake',
        )}
      >
        <GlassLayers />
        <Blocks
          size={20}
          strokeWidth={1.6}
          className="transition-transform duration-300 ease-spring group-hover:scale-110 group-aria-expanded:scale-95"
        />
        <StatusDot
          tone={tone}
          pulse={health === 'blocked'}
          className={cx(
            'absolute -top-0.5 -right-0.5 ring-[3px] ring-black/55',
            health === null && 'opacity-40',
          )}
        />
      </button>

      {/* Краткий статус при наведении. Размытие допустимо: карточка сама не меняется. */}
      <div
        role="tooltip"
        className="hover-card mat-popover absolute top-0 right-[calc(100%+10px)] w-[264px] p-3.5"
      >
        <p className="caps text-fg-3">{t.integration.hoverTitle}</p>
        <p className="mt-2 flex items-center gap-2 text-body font-semibold text-fg">
          <StatusDot tone={tone} />
          {headline}
        </p>
        {status !== null && (
          <p className="mt-1 text-label text-fg-2">{summarize(status, descriptor, t)}</p>
        )}
        <p className="mt-3 flex items-center gap-1.5 border-t border-line-subtle pt-2.5 text-caption text-fg-4">
          <MousePointerClick size={13} strokeWidth={1.8} />
          {t.integration.hoverOpen}
        </p>
      </div>

      <Popover open={open} onClose={close} anchor={anchor} width={380}>
        <IntegrationPanel
          gameId={gameId}
          focus={focus?.to == null ? null : { to: focus.to, at: focus.at }}
        />
      </Popover>
    </div>
  );
}
