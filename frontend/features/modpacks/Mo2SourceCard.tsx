// Папка экземпляра Mod Organizer 2 в панели интеграции: как папка игры, только для сборок.
import { Blocks, Eraser, FolderOpen } from 'lucide-react';
import type { GameId } from '@shared/games';
import { cx, ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Badge } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Spinner } from '../../design/primitives/Spinner';
import { useT } from '../../locales/i18n';
import { PathText } from '../integration/PathText';
import { useModpackActions } from './actions';
import { useModpacks } from './modpacks-store';

export function Mo2SourceCard({ gameId }: { gameId: GameId }) {
  const t = useT();
  const entry = useModpacks(gameId);
  const actions = useModpackActions(gameId);
  const source = entry.status?.source;

  if (source === undefined) {
    return entry.error === null ? <Spinner size={16} className="text-fg-3" /> : null;
  }
  if (source === null) {
    return (
      <div className="mat-well rounded-plate p-4">
        <p className="text-body font-medium text-fg-2">{t.modpacks.sourceMissing}</p>
        <p className="mt-1 text-caption text-fg-4">{t.modpacks.sourceHint}</p>
        <Button
          className="mt-3"
          size="sm"
          variant="secondary"
          loading={entry.busy}
          icon={<FolderOpen {...ICON_SM} />}
          onClick={() => void actions.pick()}
        >
          {t.integration.pick}
        </Button>
      </div>
    );
  }

  const ok = source.problem === null;
  return (
    <div className="mat-plate rounded-plate p-3.5">
      <div className="flex items-start gap-3">
        <span
          className={cx(
            'squircle size-9',
            ok ? 'bg-success/12 text-success' : 'bg-warning/12 text-warning',
          )}
        >
          <Blocks {...ICON_SM} />
        </span>
        <div className="min-w-0 flex-1">
          <PathText path={source.path} />
          <div className="mt-1.5">
            <Badge tone={ok ? 'success' : 'warning'}>
              {source.problem === null
                ? t.modpacks.sourceReady(source.version, source.profiles.length)
                : t.modpacks.problems[source.problem]}
            </Badge>
          </div>
        </div>
        <div className="flex gap-0.5">
          <IconButton
            size="sm"
            label={t.integration.change}
            icon={<FolderOpen {...ICON_SM} />}
            disabled={entry.busy}
            onClick={() => void actions.pick()}
          />
          <IconButton
            size="sm"
            label={t.integration.clear}
            icon={<Eraser {...ICON_SM} />}
            hoverTone
            tone="danger"
            disabled={entry.busy}
            onClick={() => void actions.clear()}
          />
        </div>
      </div>
    </div>
  );
}
