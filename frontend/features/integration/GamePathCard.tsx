import { Eraser, FolderOpen, HardDrive, ScanSearch } from 'lucide-react';
import type { GameId, GamePathStatus } from '@shared/games';
import { cx, ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Badge } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { useT } from '../../locales/i18n';
import { useIntegrationActions } from './actions';
import { PathText } from './PathText';

export function GamePathCard(props: {
  gameId: GameId;
  gamePath: GamePathStatus | null;
  busy: boolean;
}) {
  const t = useT();
  const actions = useIntegrationActions(props.gameId);

  if (props.gamePath === null) {
    return (
      <div className="mat-well rounded-plate p-4">
        <p className="text-body font-medium text-fg-2">{t.integration.gameMissing}</p>
        <p className="mt-1 text-caption text-fg-4">{t.integration.gameMissingHint}</p>
        <div className="mt-3 flex gap-2">
          <Button
            size="sm"
            variant="tinted"
            tone="info"
            loading={props.busy}
            icon={<ScanSearch {...ICON_SM} />}
            onClick={() => void actions.detect()}
          >
            {t.integration.detect}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={props.busy}
            icon={<FolderOpen {...ICON_SM} />}
            onClick={() => void actions.pick()}
          >
            {t.integration.pick}
          </Button>
        </div>
      </div>
    );
  }

  const { path, source, valid } = props.gamePath;
  return (
    <div className="mat-plate rounded-plate p-3.5">
      <div className="flex items-start gap-3">
        <span
          className={cx(
            'squircle size-9',
            valid ? 'bg-success/12 text-success' : 'bg-warning/12 text-warning',
          )}
        >
          <HardDrive {...ICON_SM} />
        </span>
        <div className="min-w-0 flex-1">
          <PathText path={path} />
          <div className="mt-1.5">
            <Badge tone={valid ? 'success' : 'warning'}>
              {!valid
                ? t.integration.gameInvalid
                : source === 'auto'
                  ? t.integration.gameFound
                  : t.integration.gameManual}
            </Badge>
          </div>
        </div>
        <div className="flex gap-0.5">
          <IconButton
            size="sm"
            label={t.integration.change}
            icon={<FolderOpen {...ICON_SM} />}
            disabled={props.busy}
            onClick={() => void actions.pick()}
          />
          <IconButton
            size="sm"
            label={t.integration.clear}
            icon={<Eraser {...ICON_SM} />}
            hoverTone
            tone="danger"
            disabled={props.busy}
            onClick={() => void actions.clear()}
          />
        </div>
      </div>
    </div>
  );
}
