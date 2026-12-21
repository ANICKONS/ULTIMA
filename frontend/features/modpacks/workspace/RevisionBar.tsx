// Нижний ряд панели вида «Изменения» (ViewBar): какая ревизия (последние сканы с изменениями),
// какие изменения строк показывать (цвет — как у точки изменения) и сводка по модам с окном
// списков.
import { Boxes } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import type { ModpackRevision } from '@shared/modpacks';
import { cx } from '../../../design/cx';
import { FloatingWindow } from '../../../design/layers/FloatingWindow';
import { useLocale } from '../../../locales/i18n';
import { formatDateTime } from '../../../shared/format';
import type { ChangeKindFilter, Changes } from './changes-store';
import type { Hue } from './views';

const KINDS: readonly ChangeKindFilter[] = ['all', 'added', 'changed', 'removed'];
const KIND_HUE: Readonly<Record<ChangeKindFilter, Hue>> = {
  all: 'neutral',
  added: 'success',
  changed: 'warning',
  removed: 'danger',
};

export function RevisionBar({ changes }: { changes: Changes }) {
  const { t, language } = useLocale();
  const rev = t.modpacks.ws.revision;
  const state = useSyncExternalStore(changes.store.subscribe, changes.store.get);
  const [modsOrigin, setModsOrigin] = useState<HTMLElement | null>(null);
  const revision = state.revisions?.find((item) => item.id === state.revision) ?? null;
  return (
    <>
      {(state.revisions ?? []).map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={item.id === state.revision}
          className="mp-sub"
          data-hue="neutral"
          title={`${formatDateTime(item.previous, language)} → ${formatDateTime(item.id, language)}`}
          onClick={() => changes.setRevision(item.id)}
        >
          {formatDateTime(item.id, language)}
        </button>
      ))}
      <span className="mx-1 h-5 w-px flex-none bg-line" aria-hidden />
      {KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={state.kind === kind}
          className="mp-sub"
          data-hue={KIND_HUE[kind]}
          onClick={() => changes.setKind(kind)}
        >
          {kind !== 'all' && <span className="mp-chip-dot" aria-hidden />}
          {rev.kinds[kind]}
          {state.counts !== null && (
            <span className="mp-sub-count">{state.counts[kind].toLocaleString(language)}</span>
          )}
        </button>
      ))}
      {revision !== null && (
        <button
          type="button"
          className="mp-action ml-auto"
          data-hue="neutral"
          onClick={(event) => setModsOrigin(event.currentTarget)}
        >
          <Boxes size={12} />
          {rev.mods(
            revision.mods.added.length,
            revision.mods.removed.length,
            revision.mods.updated.length,
          )}
        </button>
      )}
      <ModsWindow revision={revision} origin={modsOrigin} onClose={() => setModsOrigin(null)} />
    </>
  );
}

function ModsWindow(props: {
  revision: ModpackRevision | null;
  origin: HTMLElement | null;
  onClose: () => void;
}) {
  const { t, language } = useLocale();
  const rev = t.modpacks.ws.revision;
  const mods = props.revision?.mods;
  const sections: { title: string; names: readonly string[]; tone: string }[] =
    mods === undefined
      ? []
      : [
          { title: rev.modsAdded, names: mods.added, tone: 'text-success' },
          { title: rev.modsRemoved, names: mods.removed, tone: 'text-danger' },
          { title: rev.modsUpdated, names: mods.updated, tone: 'text-warning' },
        ];
  return (
    <FloatingWindow
      open={props.origin !== null && props.revision !== null}
      onClose={props.onClose}
      origin={props.origin}
      size="sm"
      icon={<Boxes size={20} strokeWidth={1.6} />}
      title={rev.modsTitle}
      {...(props.revision === null
        ? {}
        : { subtitle: rev.modsSubtitle(formatDateTime(props.revision.id, language)) })}
    >
      <div className="max-h-[52vh] space-y-4 overflow-y-auto pr-1">
        {sections.map((section) => (
          <section key={section.title}>
            <p className={cx('caps mb-1.5', section.tone)}>
              {section.title} · {section.names.length}
            </p>
            {section.names.length === 0 ? (
              <p className="text-caption text-fg-4">{rev.modsNone}</p>
            ) : (
              <ul className="space-y-1">
                {section.names.map((name) => (
                  <li key={name} className="truncate text-label text-fg-2" title={name}>
                    {name}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </FloatingWindow>
  );
}
