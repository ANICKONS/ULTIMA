// Карточка подготовки вместо зоны открытия мода: пока нет обязательных инструментов,
// редактор недоступен, и это видно сразу, а не после попытки открыть мод.
import { Download, Wrench } from 'lucide-react';
import type { GameDescriptor, IntegrationStatus } from '@shared/games';
import { ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { useIntegrationActions } from '../integration/actions';
import type { IntegrationEntry } from '../integration/integration-store';
import { ToolRow } from '../integration/ToolRow';

export function SetupCard(props: {
  descriptor: GameDescriptor;
  status: IntegrationStatus;
  entry: IntegrationEntry;
}) {
  const t = useT();
  const actions = useIntegrationActions(props.descriptor.id);
  const required = props.descriptor.tools.filter((tool) => tool.requiredFor === 'open');
  const installable = required.filter((tool) => {
    const state = props.status.tools.find((item) => item.id === tool.id)?.state;
    return tool.kind === 'tool' && state !== 'installed' && state !== 'update';
  });
  const busy = props.entry.pending.some((key) => key.startsWith('tool:'));

  return (
    <div className="mat-plate overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_0%_0%,rgb(var(--warning)/0.12),transparent_55%)]"
      />
      <div className="relative grid gap-6 p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="flex items-start gap-4">
          <span className="squircle size-12 bg-warning/12 text-warning">
            <Wrench size={22} strokeWidth={1.6} />
          </span>
          <div className="min-w-0">
            <h2 className="text-heading font-semibold text-fg">{t.projects.blockedTitle}</h2>
            <p className="mt-1 text-body text-fg-3">{t.projects.blockedText}</p>
            {installable.length > 0 && (
              <Button
                className="mt-5"
                variant="primary"
                size="lg"
                loading={busy}
                icon={<Download {...ICON_SM} />}
                onClick={() => {
                  void (async () => {
                    for (const tool of installable) await actions.install(tool.id, tool.name);
                  })();
                }}
              >
                {t.projects.installAll}
              </Button>
            )}
          </div>
        </div>
        <div className="space-y-2">
          {required.map((tool) => (
            <ToolRow
              key={tool.id}
              gameId={props.descriptor.id}
              tool={tool}
              status={props.status.tools.find((item) => item.id === tool.id)}
              busy={props.entry.pending.includes(`tool:${tool.id}`)}
              progress={props.entry.progress[tool.id]}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
