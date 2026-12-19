// Содержимое панели «Интеграция с игрой»: вверху «Что сделать» (первое нерешённое дело и
// кнопка), ниже инструменты, папка игры, что ULTIMA ставит в игру (MSC: MSCLoc API), у BG3 — MO2.
// Строка этого дела подсвечена; панель, открытая с просьбой (`focus`), прокручивается к ней.
import { Blocks, Gamepad2, HardDrive, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { integrationHealth, type GameId } from '@shared/games';
import { useGame } from '../../app/games';
import { ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { StatusDot } from '../../design/primitives/Controls';
import { Spinner } from '../../design/primitives/Spinner';
import { useT } from '../../locales/i18n';
import { errorText } from '../../app/toasts';
import { Mo2SourceCard } from '../modpacks/Mo2SourceCard';
import { ComponentRow } from './ComponentRow';
import { GamePathCard } from './GamePathCard';
import { HEALTH_TONE } from './health';
import { integration, useIntegration } from './integration-store';
import { lessonAnchor, type LessonAnchor } from '../lessons/anchors';
import { NextTask } from './NextTask';
import { nextTask, taskTarget } from './next-task';

/** Куда смотреть в панели: на папку игры или на инструменты (их первое нерешённое дело). */
export type IntegrationFocus = 'path' | 'tools';

/** Подсветка строки, к которой прокрутили панель, держится столько. */
const FOCUS_MS = 2_400;
import { ToolRow } from './ToolRow';

function Section(props: {
  icon: ReactNode;
  title: string;
  anchor?: LessonAnchor;
  children: ReactNode;
}) {
  return (
    <section
      className="px-4 py-3.5 [&+&]:border-t [&+&]:border-line-subtle"
      {...(props.anchor === undefined ? {} : lessonAnchor(props.anchor))}
    >
      <h3 className="mb-2.5 flex items-center gap-2 text-fg-3">
        {props.icon}
        <span className="caps">{props.title}</span>
      </h3>
      <div className="space-y-2">{props.children}</div>
    </section>
  );
}

export function IntegrationPanel({
  gameId,
  focus = null,
}: {
  gameId: GameId;
  focus?: { to: IntegrationFocus; at: number } | null;
}) {
  const t = useT();
  const { descriptor } = useGame(gameId);
  const entry = useIntegration(gameId);
  const status = entry.status;
  const body = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const task = status === null ? null : nextTask(status, descriptor);
  const target = task === null ? null : taskTarget(task);

  // Открыли с просьбой: прокрутить к нужной строке и на миг подсветить её ярче.
  useEffect(() => {
    if (focus === null || status === null) return undefined;
    const id =
      focus.to === 'path' ? 'path' : target?.startsWith('tool:') === true ? target : 'tools';
    const frame = requestAnimationFrame(() => {
      body.current
        ?.querySelector(`[data-int="${id}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setFlash(id);
    });
    const timer = setTimeout(() => setFlash(null), FOCUS_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [focus?.at, status === null]); // eslint-disable-line react-hooks/exhaustive-deps -- по просьбе
  const mark = (id: string) => ({
    'data-int': id,
    'data-attention': id === target || undefined,
    'data-flash': id === flash || undefined,
  });

  if (status === null) {
    return (
      <div className="flex flex-col items-center gap-3 p-8 text-center">
        {entry.error === null ? (
          <Spinner size={20} />
        ) : (
          <>
            <p className="text-body text-fg-2">{errorText(entry.error, t)}</p>
            <Button
              size="sm"
              onClick={() => void integration.refresh(gameId).catch(() => undefined)}
            >
              {t.common.retry}
            </Button>
          </>
        )}
      </div>
    );
  }

  const health = integrationHealth(status, descriptor);
  return (
    <div className="flex min-h-0 flex-col">
      <header className="flex items-center gap-3 px-4 pt-4 pb-3">
        <span className="squircle mat-raised size-9 text-fg">
          <Blocks {...ICON_SM} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-fg">{t.integration.title}</p>
          <p className="flex items-center gap-1.5 text-caption text-fg-3">
            <StatusDot tone={HEALTH_TONE[health]} />
            {t.health[health]}
          </p>
        </div>
      </header>
      {task !== null && (
        <div className="px-4 pb-1">
          <NextTask gameId={gameId} task={task} pending={entry.pending} />
        </div>
      )}
      <div ref={body} className="min-h-0 overflow-y-auto">
        <Section
          icon={<Wrench {...ICON_SM} />}
          title={t.integration.tools}
          anchor="integration.tools"
        >
          <div className="space-y-2" {...mark('tools')}>
            {descriptor.tools.map((tool) => (
              <div key={tool.id} className="int-mark" {...mark(`tool:${tool.id}`)}>
                <ToolRow
                  gameId={gameId}
                  tool={tool}
                  status={status.tools.find((item) => item.id === tool.id)}
                  busy={entry.pending.includes(`tool:${tool.id}`)}
                  progress={entry.progress[tool.id]}
                  compact
                />
              </div>
            ))}
          </div>
        </Section>
        <Section
          icon={<HardDrive {...ICON_SM} />}
          title={t.integration.gamePath}
          anchor="integration.path"
        >
          <div className="int-mark" {...mark('path')}>
            <GamePathCard
              gameId={gameId}
              gamePath={status.gamePath}
              busy={entry.pending.includes('path')}
            />
          </div>
        </Section>
        {descriptor.components.length > 0 && (
          <Section
            icon={<Gamepad2 {...ICON_SM} />}
            title={t.integration.inGame}
            anchor="integration.components"
          >
            {descriptor.components.map((component) => (
              <div key={component.id} className="int-mark" {...mark(`component:${component.id}`)}>
                <ComponentRow
                  gameId={gameId}
                  component={component}
                  status={status.components.find((item) => item.id === component.id)}
                  busy={entry.pending.includes(`component:${component.id}`)}
                  progress={entry.progress[component.id]}
                />
              </div>
            ))}
          </Section>
        )}
        {descriptor.features.modpacks && (
          <Section
            icon={<Blocks {...ICON_SM} />}
            title={t.integration.mo2}
            anchor="integration.mo2"
          >
            <Mo2SourceCard gameId={gameId} />
          </Section>
        )}
      </div>
      <footer className="flex items-center gap-2 border-t border-line-subtle px-4 py-3 text-caption text-fg-4">
        <ShieldCheck size={13} strokeWidth={1.8} className="flex-none" />
        {descriptor.components.length > 0
          ? `${t.integration.tools_note} ${t.integration.components_note}`
          : t.integration.tools_note}
      </footer>
    </div>
  );
}
