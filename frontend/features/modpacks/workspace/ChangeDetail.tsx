// Изменение строки в ревизии: что было и что стало (с подсветкой слов), мод и состояние
// строки сейчас. «Показать в строках» открывает её в виде «Строки» со сверкой перевода.
import { ArrowRight, Copy, X } from 'lucide-react';
import type { ModpackChange } from '@shared/modpacks';
import { toast } from '../../../app/toasts';
import { ICON_SM, ICON_XS, type Tone } from '../../../design/cx';
import { Button } from '../../../design/primitives/Button';
import { Badge } from '../../../design/primitives/Controls';
import { IconButton } from '../../../design/primitives/IconButton';
import { useT } from '../../../locales/i18n';
import { DiffText } from './DiffText';

const KIND_TONE: Record<ModpackChange['kind'], Tone> = {
  added: 'success',
  changed: 'warning',
  removed: 'danger',
};

export function ChangeDetail(props: {
  change: ModpackChange;
  onClose: () => void;
  onShowRow: (key: string) => void;
}) {
  const t = useT();
  const ws = t.modpacks.ws;
  const rev = ws.revision;
  const { change } = props;
  const before = change.before ?? '';
  const after = change.after ?? '';
  return (
    <aside className="mp-detail">
      <header className="flex flex-none items-start gap-2 px-4 pt-3.5 pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={KIND_TONE[change.kind]}>{rev.kindBadge[change.kind]}</Badge>
            {/* Состояние строки сейчас — если оно говорит больше, чем вид изменения. */}
            {change.state !== null &&
              !(change.kind === 'changed' && change.state === 'changed') && (
                <Badge>{`${rev.now}: ${ws.states[change.state].toLowerCase()}`}</Badge>
              )}
          </div>
          <p className="mt-2 truncate text-label font-semibold text-fg" title={change.mod}>
            {change.mod}
          </p>
          <button
            type="button"
            className="mt-0.5 flex max-w-full items-center gap-1.5 font-mono text-caption text-fg-4 hover:text-fg-2"
            title={ws.detail.key}
            onClick={() => {
              void navigator.clipboard
                .writeText(change.key)
                .then(() => toast({ tone: 'success', title: ws.detail.copied }))
                .catch(() => undefined);
            }}
          >
            <span className="truncate">{change.key}</span>
            <Copy {...ICON_XS} className="flex-none" />
          </button>
        </div>
        <IconButton
          size="sm"
          label={ws.detail.close}
          icon={<X {...ICON_SM} />}
          onClick={props.onClose}
        />
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-5">
        {change.before !== null && (
          <section
            className="mp-block"
            data-tone={change.kind === 'removed' ? 'danger' : 'warning'}
          >
            <p className="mp-block-label text-danger">{rev.before}</p>
            <p className="mp-block-text">
              <DiffText before={before} after={after} side="before" />
            </p>
          </section>
        )}
        {change.after !== null && (
          <section className="mp-block">
            <p className="mp-block-label text-success">{rev.after}</p>
            <p className="mp-block-text">
              <DiffText before={before} after={after} side="after" />
            </p>
          </section>
        )}
        {change.kind === 'removed' ? (
          <p className="text-caption text-fg-4">{rev.removedRow}</p>
        ) : (
          <Button
            size="sm"
            icon={<ArrowRight {...ICON_SM} />}
            onClick={() => props.onShowRow(change.key)}
          >
            {rev.showRow}
          </Button>
        )}
      </div>
    </aside>
  );
}
