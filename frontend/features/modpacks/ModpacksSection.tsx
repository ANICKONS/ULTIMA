// «Перевод сборок» (BG3): экземпляр Mod Organizer 2 с профилями и папки с паками (распакованная
// сборка, папка Mods под Vortex). Карточка — скан, итог, перевод и переход на экран сборки.
import {
  Boxes,
  FolderOpen,
  FolderPlus,
  Package,
  Layers,
  Pause,
  Play,
  ScanSearch,
  ArrowRight,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import type { GameId } from '@shared/games';
import { DEFAULT_TARGET_LANGUAGE } from '@shared/languages';
import type { ModpackProfileSummary, ModpackSummary } from '@shared/modpacks';
import { ICON_SM, ICON_XS } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import {
  Badge,
  EmptyState,
  MetaChip,
  PillDivider,
  ProgressBar,
} from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Spinner } from '../../design/primitives/Spinner';
import { useLocale, useT } from '../../locales/i18n';
import { formatBytes, formatDuration, relativeTime } from '../../shared/format';
import { openModpack } from '../../app/navigation';
import { useModpackActions } from './actions';
import { scanKeyOf, useModpacks, type ScanProgress } from './modpacks-store';
import { lessonAnchor } from '../lessons/anchors';

export function ModpacksSection({ gameId }: { gameId: GameId }) {
  const t = useT();
  const entry = useModpacks(gameId);
  const actions = useModpackActions(gameId);
  const source = entry.status?.source;

  if (source === undefined) {
    return (
      <div className="grid h-24 place-items-center">
        {entry.error === null ? <Spinner size={20} className="text-fg-3" /> : null}
      </div>
    );
  }
  const folders = (entry.projects ?? []).filter((item) => item.kind === 'folder');
  const addFolder = (
    <Button
      variant="secondary"
      size={source === null && folders.length === 0 ? 'lg' : 'sm'}
      icon={<FolderPlus {...ICON_SM} />}
      title={t.modpacks.folder.addHint}
      {...lessonAnchor('modpacks.folder')}
      onClick={() => void actions.addFolder(DEFAULT_TARGET_LANGUAGE)}
    >
      {t.modpacks.folder.add}
    </Button>
  );
  const folderSection =
    folders.length === 0 ? null : (
      <FolderSection gameId={gameId} projects={folders} scans={entry.scans} add={addFolder} />
    );
  if (source === null) {
    return folders.length === 0 ? (
      <Intro
        action={
          <div className="flex flex-wrap gap-2" {...lessonAnchor('modpacks.source')}>
            <Button
              variant="primary"
              size="lg"
              loading={entry.busy}
              icon={<FolderOpen {...ICON_SM} />}
              onClick={() => void actions.pick()}
            >
              {t.modpacks.pickSource}
            </Button>
            {addFolder}
          </div>
        }
      />
    ) : (
      <div className="space-y-8 pt-3">
        <div className="flex justify-end" {...lessonAnchor('modpacks.source')}>
          <Button
            size="sm"
            variant="secondary"
            loading={entry.busy}
            icon={<FolderOpen {...ICON_SM} />}
            onClick={() => void actions.pick()}
          >
            {t.modpacks.pickSource}
          </Button>
        </div>
        {folderSection}
      </div>
    );
  }

  return (
    <div className="space-y-8 pt-3">
      <div className="flex items-center gap-3" {...lessonAnchor('modpacks.source')}>
        <span className="squircle mat-raised size-9 flex-none text-fg-2">
          <Boxes {...ICON_SM} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-caption text-fg-2" title={source.path}>
            {source.path}
          </p>
          <p className="text-caption text-fg-4">
            {source.problem === null
              ? t.modpacks.sourceReady(source.version, source.profiles.length)
              : t.modpacks.problems[source.problem]}
          </p>
        </div>
        <IconButton
          size="sm"
          label={t.integration.change}
          icon={<FolderOpen {...ICON_SM} />}
          disabled={entry.busy}
          onClick={() => void actions.pick()}
        />
        {folders.length === 0 && addFolder}
      </div>

      {source.problem !== null ? (
        <EmptyState
          icon={<TriangleAlert size={22} strokeWidth={1.6} />}
          title={t.modpacks.problems[source.problem]}
          text={t.modpacks.notMo2Text}
          action={
            <Button
              variant="secondary"
              loading={entry.busy}
              icon={<FolderOpen {...ICON_SM} />}
              onClick={() => void actions.pick()}
            >
              {t.modpacks.pickSource}
            </Button>
          }
        />
      ) : (
        <section {...lessonAnchor('modpacks.profiles')}>
          <PillDivider icon={<Layers {...ICON_SM} />} count={source.profiles.length}>
            {t.modpacks.profiles}
          </PillDivider>
          {source.profiles.length === 0 ? (
            <EmptyState
              quiet
              icon={<Layers size={26} strokeWidth={1.5} />}
              title={t.modpacks.noProfiles}
            />
          ) : (
            <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 glass:gap-5">
              {source.profiles.map((profile, index) => (
                <ProfileCard
                  key={profile.name}
                  gameId={gameId}
                  profile={profile}
                  project={entry.projects?.find(
                    (item) =>
                      item.instance.toLowerCase() === source.path.toLowerCase() &&
                      item.profile === profile.name &&
                      item.language === DEFAULT_TARGET_LANGUAGE,
                  )}
                  progress={entry.scans[profile.name]}
                  index={index}
                />
              ))}
            </ul>
          )}
        </section>
      )}
      {folderSection}
    </div>
  );
}

/** Сборки из папок с паками: карточки проектов и кнопка «Сборка из папки». */
function FolderSection(props: {
  gameId: GameId;
  projects: readonly ModpackSummary[];
  scans: Readonly<Record<string, ScanProgress>>;
  add: ReactNode;
}) {
  const t = useT();
  const actions = useModpackActions(props.gameId);
  return (
    <section {...lessonAnchor('modpacks.folders')}>
      <PillDivider icon={<Package {...ICON_SM} />} count={props.projects.length}>
        {t.modpacks.folder.title}
      </PillDivider>
      <div className="mt-4 flex justify-end">{props.add}</div>
      <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 glass:gap-5">
        {props.projects.map((project, index) => (
          <ProjectCard
            key={project.id}
            gameId={props.gameId}
            title={project.name}
            chips={
              <MetaChip title={project.instance}>
                <span className="max-w-[240px] truncate font-mono">{project.instance}</span>
              </MetaChip>
            }
            action={
              <IconButton
                size="sm"
                label={t.modpacks.folder.relocate}
                icon={<FolderOpen {...ICON_SM} />}
                disabled={props.scans[scanKeyOf(project)] !== undefined || project.job !== null}
                onClick={() => void actions.relocate(project.id)}
              />
            }
            project={project}
            progress={props.scans[scanKeyOf(project)]}
            index={index}
            onScan={() => void actions.rescan(project)}
            onCancelScan={() => void actions.cancelScan(scanKeyOf(project))}
          />
        ))}
      </ul>
    </section>
  );
}

function ProfileCard(props: {
  gameId: GameId;
  profile: ModpackProfileSummary;
  project: ModpackSummary | undefined;
  progress: ScanProgress | undefined;
  index: number;
}) {
  const { t, language } = useLocale();
  const actions = useModpackActions(props.gameId);
  const { profile } = props;
  return (
    <ProjectCard
      gameId={props.gameId}
      title={profile.name}
      {...(profile.active ? { action: <Badge tone="game">{t.modpacks.active}</Badge> } : {})}
      chips={
        <>
          <MetaChip>{t.modpacks.stats(profile.mods, profile.paks)}</MetaChip>
          <MetaChip>{formatBytes(profile.bytes, language)}</MetaChip>
        </>
      }
      project={props.project}
      progress={props.progress}
      index={props.index}
      onScan={() => void actions.scan(profile.name, DEFAULT_TARGET_LANGUAGE)}
      onCancelScan={() => void actions.cancelScan(profile.name)}
    />
  );
}

/** Карточка сборки: что это, итог скана и перевода, скан и переход на экран сборки. */
function ProjectCard(props: {
  gameId: GameId;
  title: string;
  /** Справа от названия: метка или кнопка. */
  action?: ReactNode;
  chips: ReactNode;
  project: ModpackSummary | undefined;
  progress: ScanProgress | undefined;
  index: number;
  onScan: () => void;
  onCancelScan: () => void;
}) {
  const { t, language } = useLocale();
  const actions = useModpackActions(props.gameId);
  const { progress } = props;
  const project = props.project;
  const [removing, setRemoving] = useState<HTMLElement | null>(null);
  const scan = project?.scan ?? null;
  const coverage = project?.progress ?? null;
  const job = project?.job ?? null;
  // Пока идёт перевод, готовое растёт вместе с задачей: итог в записи — после её конца.
  const ready =
    coverage === null
      ? 0
      : coverage.translated + coverage.native + (job === null ? 0 : job.done - job.failed);
  const changes = scan?.changes ?? null;
  return (
    <li
      className="cascade mat-plate flex flex-col gap-3 rounded-plate p-4"
      style={{ '--i': props.index, '--step': '50ms' } as CSSProperties}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 truncate text-body font-semibold text-fg" title={props.title}>
          {props.title}
        </p>
        {props.action}
        {project !== undefined && (
          <IconButton
            size="sm"
            tone="danger"
            hoverTone
            label={t.modpacks.remove}
            icon={<Trash2 {...ICON_SM} />}
            disabled={progress !== undefined || project.job !== null}
            onClick={(event) => setRemoving(event.currentTarget)}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">{props.chips}</div>

      {scan !== null && coverage !== null && (
        <div className="space-y-2.5 border-t border-line-subtle pt-3">
          <div>
            <p className="mb-1.5 text-body font-semibold text-fg tabular">
              {t.modpacks.coverage(ready, coverage.strings)}
            </p>
            <ProgressBar
              tone="success"
              value={coverage.strings === 0 ? 1 : ready / coverage.strings}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {coverage.native > 0 && <MetaChip>{t.modpacks.fromMods(coverage.native)}</MetaChip>}
            {scan.mcm > 0 && (
              <MetaChip title={t.modpacks.mcmHint}>{t.modpacks.mcm(scan.mcm)}</MetaChip>
            )}
            {coverage.changed > 0 && (
              <MetaChip tone="warning" title={t.modpacks.changedHint}>
                {t.modpacks.changed(coverage.changed)}
              </MetaChip>
            )}
            {coverage.stale > 0 && (
              <MetaChip tone="warning" title={t.modpacks.staleHint}>
                {t.modpacks.stale(coverage.stale)}
              </MetaChip>
            )}
            {coverage.failed > 0 && (
              <MetaChip tone="danger">{t.modpacks.failed(coverage.failed)}</MetaChip>
            )}
            {scan.errorCount > 0 && (
              <MetaChip
                tone="warning"
                icon={<TriangleAlert {...ICON_XS} />}
                title={scan.errors.map((item) => `${item.pak}: ${item.message}`).join('\n')}
              >
                {t.modpacks.errors(scan.errorCount)}
              </MetaChip>
            )}
            {!scan.loadOrder && scan.conflicts > 0 && (
              <MetaChip
                tone="warning"
                icon={<TriangleAlert {...ICON_XS} />}
                title={t.modpacks.conflictsHint}
              >
                {t.modpacks.conflicts(scan.conflicts)}
              </MetaChip>
            )}
          </div>
          {changes !== null && changes.added + changes.changed > 0 && (
            <p className="text-caption text-fg-3">
              {t.modpacks.changes(changes.added, changes.changed)}
            </p>
          )}
          {scan.transferred > 0 && (
            <p className="text-caption text-fg-3">{t.modpacks.transferred(scan.transferred)}</p>
          )}
          {scan.continued !== null && (
            <p className="text-caption text-fg-3">
              {t.modpacks.continued(
                scan.continued.name,
                scan.continued.version,
                scan.continued.author,
                scan.continued.imported,
              )}
            </p>
          )}
          {scan.previous.length > 0 && (
            <p className="text-caption text-fg-4">
              {t.modpacks.previous(scan.previous.join(', '))}
            </p>
          )}
          <p className="text-caption text-fg-4">
            {t.modpacks.scannedAt(relativeTime(scan.scannedAt, language))}
            {project?.lastPack != null &&
              ` · ${t.modpacks.packedAt(project.lastPack.version, relativeTime(project.lastPack.at, language))}`}
            {project?.installed != null &&
              ` · ${t.modpacks.installedAt(project.installed.version)}`}
          </p>
        </div>
      )}

      <div className="mt-auto flex items-center gap-2 pt-1">
        {progress !== undefined ? (
          <OperationRow
            label={
              progress.phase === null
                ? t.modpacks.preparing
                : (t.modpacks.phases[progress.phase] ?? progress.phase)
            }
            counter={
              progress.phase === 'paks' && progress.total > 0
                ? `${progress.done} / ${progress.total}`
                : null
            }
            value={
              progress.phase === 'paks' && progress.total > 0
                ? progress.done / progress.total
                : null
            }
            tone="game"
          >
            <IconButton
              size="sm"
              label={t.modpacks.stopScan}
              icon={<X {...ICON_SM} />}
              onClick={props.onCancelScan}
            />
          </OperationRow>
        ) : job !== null && project !== undefined ? (
          <OperationRow
            label={(() => {
              const percent = job.total === 0 ? 0 : Math.floor((job.done / job.total) * 100);
              return job.paused ? t.modpacks.pausedLabel(percent) : t.modpacks.translating(percent);
            })()}
            counter={
              job.etaSec === null || job.paused
                ? `${job.done.toLocaleString(language)} / ${job.total.toLocaleString(language)}`
                : t.modpacks.eta(formatDuration(job.etaSec, language))
            }
            value={job.total === 0 ? null : job.done / job.total}
            tone="ai"
          >
            <IconButton
              size="sm"
              label={job.paused ? t.modpacks.resume : t.modpacks.pause}
              icon={job.paused ? <Play {...ICON_SM} /> : <Pause {...ICON_SM} />}
              onClick={() =>
                void (job.paused ? actions.resume(project.id) : actions.pause(project.id))
              }
            />
            <IconButton
              size="sm"
              label={t.modpacks.stop}
              icon={<Square {...ICON_SM} />}
              onClick={() => void actions.stop(project.id)}
            />
          </OperationRow>
        ) : (
          <>
            <span className="flex-1" />
            <Button
              size="sm"
              variant={scan === null ? 'tinted' : 'secondary'}
              tone={scan === null ? 'game' : 'neutral'}
              icon={<ScanSearch {...ICON_SM} />}
              onClick={props.onScan}
            >
              {scan === null ? t.modpacks.scan : t.modpacks.rescan}
            </Button>
            {project !== undefined && scan !== null && (
              <Button
                size="sm"
                variant="tinted"
                tone="game"
                icon={<ArrowRight {...ICON_SM} />}
                onClick={() => openModpack(props.gameId, project.id)}
              >
                {t.modpacks.open}
              </Button>
            )}
          </>
        )}
      </div>
      {project !== undefined && (
        <FloatingWindow
          open={removing !== null}
          onClose={() => setRemoving(null)}
          origin={removing}
          size="sm"
          icon={<Trash2 size={20} strokeWidth={1.6} />}
          title={t.modpacks.removeTitle}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>{t.common.cancel}</Button>
              <Button
                variant="tinted"
                tone="danger"
                icon={<Trash2 {...ICON_SM} />}
                onClick={() => {
                  setRemoving(null);
                  void actions.remove(project);
                }}
              >
                {t.modpacks.removeConfirm}
              </Button>
            </>
          }
        >
          <p className="text-body text-fg-2">{t.modpacks.removeText(project.name)}</p>
        </FloatingWindow>
      )}
    </li>
  );
}

/** Идущая операция в карточке: подпись, счётчик, полоса и кнопки справа. */
function OperationRow(props: {
  label: string;
  counter: string | null;
  value: number | null;
  tone: 'game' | 'ai';
  children: ReactNode;
}) {
  return (
    <>
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 flex justify-between gap-2 text-caption text-fg-3">
          <span className="truncate">{props.label}</span>
          {props.counter !== null && <span className="tabular">{props.counter}</span>}
        </p>
        <ProgressBar tone={props.tone} value={props.value} />
      </div>
      {props.children}
    </>
  );
}

/** Пока папка MO2 не выбрана: что делает раздел и с чего начать. */
function Intro({ action }: { action: ReactNode }) {
  const t = useT();
  return (
    <div className="mat-plate overflow-hidden p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_100%_0%,rgb(var(--game)/0.14),transparent_60%)]"
      />
      <div className="relative flex flex-col gap-8 md:flex-row md:items-center">
        <div className="max-w-md">
          <span className="squircle mat-raised mb-4 size-12 text-fg">
            <Boxes size={22} strokeWidth={1.6} />
          </span>
          <h2 className="text-heading font-semibold text-fg">{t.modpacks.title}</h2>
          <p className="mt-2 text-body text-fg-3">{t.modpacks.text}</p>
          <p className="mt-1 text-caption text-fg-4">{t.modpacks.introHint}</p>
          <div className="mt-5">{action}</div>
        </div>
        <ol className="flex flex-1 flex-wrap items-center gap-2 md:justify-end">
          {t.modpacks.steps.map((step, index) => (
            <li
              key={step}
              className="cascade mat-raised flex h-9 items-center gap-2 rounded-full pr-4 pl-1.5 text-label text-fg-2"
              style={{ '--i': index, '--step': '70ms' } as CSSProperties}
            >
              <span className="grid size-6 place-items-center rounded-full bg-white/8 text-caption font-semibold text-fg">
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
