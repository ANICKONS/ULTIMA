// «Что сделать» вверху панели интеграции: первое нерешённое дело простыми словами и одна
// кнопка, которая его делает. Его строка ниже подсвечена. Всё готово — зелёная строка.
// Порядок — как в кратком статусе кнопки: инструменты, папка игры, что ставится в игру.
import { CircleCheck, Download, ExternalLink, FolderOpen, ScanSearch } from 'lucide-react';
import type { ReactNode } from 'react';
import type { GameId } from '@shared/games';
import { ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { call } from '../../platform/ipc';
import { lessonAnchor } from '../lessons/anchors';
import { useIntegrationActions } from './actions';
import type { IntegrationTask } from './next-task';

export function NextTask(props: {
  gameId: GameId;
  task: IntegrationTask;
  pending: readonly string[];
}) {
  const t = useT();
  const s = t.integration.next;
  const actions = useIntegrationActions(props.gameId);
  const { task } = props;

  if (task.kind === 'done') {
    return (
      <div className="int-next" data-done {...lessonAnchor('integration.next')}>
        <CircleCheck size={16} strokeWidth={2} className="flex-none text-success" aria-hidden />
        <p className="text-label text-fg-2">{s.done}</p>
      </div>
    );
  }

  let title: string;
  let text: string;
  let action: ReactNode;
  if (task.kind === 'tool') {
    const { tool } = task;
    const busy = props.pending.includes(`tool:${tool.id}`);
    title = task.update ? s.toolUpdate(tool.name) : s.tool(tool.name);
    text = tool.requiredFor === 'open' ? s.toolOpen : s.toolPack;
    const viaWinget = tool.kind === 'runtime' && tool.installVia === 'winget';
    action =
      tool.kind === 'runtime' && !viaWinget ? (
        tool.homepage === undefined ? null : (
          <Button
            size="sm"
            variant="tinted"
            tone="info"
            icon={<ExternalLink {...ICON_SM} />}
            onClick={() => void call('app:openExternal', { url: tool.homepage ?? '' })}
          >
            {t.integration.download}
          </Button>
        )
      ) : (
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          icon={<Download {...ICON_SM} />}
          onClick={() => void actions.install(tool.id, tool.name, tool.homepage)}
        >
          {task.update ? t.integration.update : t.integration.install}
        </Button>
      );
  } else if (task.kind === 'path') {
    const busy = props.pending.includes('path');
    title = task.invalid ? s.pathInvalid : s.path;
    text = s.pathText;
    action = (
      <>
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          icon={<ScanSearch {...ICON_SM} />}
          onClick={() => void actions.detect()}
        >
          {t.integration.detect}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          icon={<FolderOpen {...ICON_SM} />}
          onClick={() => void actions.pick()}
        >
          {t.integration.pick}
        </Button>
      </>
    );
  } else {
    const { component } = task;
    const busy = props.pending.includes(`component:${component.id}`);
    title = s.component(component.name);
    text = s.componentText;
    action = (
      <Button
        size="sm"
        variant="primary"
        loading={busy}
        icon={<Download {...ICON_SM} />}
        onClick={() => void actions.installComponent(component.id, component.name)}
      >
        {t.integration.install}
      </Button>
    );
  }

  return (
    <div className="int-next" {...lessonAnchor('integration.next')}>
      <div className="min-w-0 flex-1">
        <p className="caps text-warning">{s.label}</p>
        <p className="mt-1 text-body font-semibold text-fg">{title}</p>
        <p className="mt-0.5 text-caption text-fg-3">{text}</p>
        {action !== null && <div className="mt-2.5 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
