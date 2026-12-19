// Экран сборки: моды по категориям слева, строки с фильтрами в центре, сверка выбранной
// строки справа. Сверху — скан, сборка пака (в архив или сразу в MO2) и авто-перевод (движок
// выбирается той же панелью, что в редакторе; переводится выбранная слева область). Скан,
// сборка и перевод живут в main: экран только показывает их ход и перечитывает строки.
import {
  PackageCheck,
  ScanSearch,
  Search,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { FloatingWindow } from '../../../design/layers/FloatingWindow';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { GameId } from '@shared/games';
import {
  MODPACK_FILTERS,
  type ModpackFilter,
  type ModpackMod,
  type ModpackScope,
  type ModpackSummary,
} from '@shared/modpacks';
import { useGame } from '../../../app/games';
import { openGame } from '../../../app/navigation';
import { errorText, toastError } from '../../../app/toasts';
import { isErrorCode } from '../../../platform/ipc';
import { cx, ICON_SM } from '../../../design/cx';
import { Button } from '../../../design/primitives/Button';
import { EmptyState, ProgressBar, Segmented } from '../../../design/primitives/Controls';
import { IconButton } from '../../../design/primitives/IconButton';
import { Spinner } from '../../../design/primitives/Spinner';
import { useLocale, useT } from '../../../locales/i18n';
import { relativeTime } from '../../../shared/format';
import { useAccount } from '../../account/account-store';
import { AutoTranslatePanel } from '../../editor/AutoTranslate';
import { DICTIONARY_LANGUAGE } from '../../dictionary/dictionary-store';
import { ExitButton } from '../../editor/EditorScreen';
import { PackMenu } from '../../editor/PackMenu';
import { useModpackActions } from '../actions';
import { modpacks, scanKeyOf, useModpacks } from '../modpacks-store';
import { ModList } from './ModList';
import { ModpackTranslateSlot } from './ModpackTranslateSlot';
import { RowDetail } from './RowDetail';
import { RowList } from './RowList';
import { ChangeDetail } from './ChangeDetail';
import { ChangeList } from './ChangeList';
import { createChanges, type Changes } from './changes-store';
import { PackSettings } from './PackSettings';
import { RevisionBar } from './RevisionBar';
import { createWorkspace, type Workspace } from './workspace-store';
import { lessonAnchor } from '../../lessons/anchors';

/** Пока идёт перевод, строки и моды перечитываются не чаще, чем раз в столько мс. */
const LIVE_REFRESH_MS = 3_000;

export function ModpackScreen(props: { gameId: GameId; modpackId: string }) {
  const t = useT();
  const ws = t.modpacks.ws;
  const entry = useModpacks(props.gameId);
  const project = entry.projects?.find((item) => item.id === props.modpackId);
  const back = () => openGame(props.gameId, 'modpacks');

  if (entry.projects === null) {
    return (
      <div className="editor-root grid h-full place-items-center">
        <Spinner size={22} className="text-fg-3" />
      </div>
    );
  }
  if (project?.scan == null) {
    return (
      <div className="editor-root grid h-full place-items-center">
        <EmptyState
          icon={<ScanSearch size={22} strokeWidth={1.6} />}
          title={project === undefined ? ws.missing : ws.notScanned}
          {...(project === undefined ? {} : { text: ws.notScannedText })}
          action={<Button onClick={back}>{ws.back}</Button>}
        />
      </div>
    );
  }
  return <ModpackView gameId={props.gameId} project={project} onBack={back} />;
}

function scopeCount(mods: readonly ModpackMod[] | null, scope: ModpackScope): number {
  return (mods ?? [])
    .filter((mod) =>
      scope.kind === 'all'
        ? true
        : scope.kind === 'mod'
          ? mod.index === scope.mod
          : mod.category === scope.name,
    )
    .reduce((sum, mod) => sum + mod.queued, 0);
}

function ModpackView(props: { gameId: GameId; project: ModpackSummary; onBack: () => void }) {
  const { t, language } = useLocale();
  const ws = t.modpacks.ws;
  const { gameId, project } = props;
  const workspace = useMemo<Workspace>(
    () =>
      createWorkspace(gameId, project.id, {
        onSaved: (saved) => modpacks.applyProject(gameId, saved),
      }),
    [gameId, project.id],
  );
  const state = useSyncExternalStore(workspace.store.subscribe, workspace.store.get);
  // Правка не сохранилась — тост (одна ошибка — один тост).
  const saveError = state.saveError;
  useEffect(() => {
    if (saveError !== null) toastError(saveError.error, t);
  }, [saveError, t]);
  const changes = useMemo<Changes>(() => createChanges(gameId, project.id), [gameId, project.id]);
  const changesState = useSyncExternalStore(changes.store.subscribe, changes.store.get);
  const [view, setView] = useState<'rows' | 'changes'>('rows');
  const hasRevisions = (changesState.revisions?.length ?? 0) > 0;
  const showChanges = view === 'changes' && hasRevisions;
  const entry = useModpacks(gameId);
  const actions = useModpackActions(gameId);
  const scanProgress = entry.scans[scanKeyOf(project)];
  const packProgress = entry.packs[project.id];
  const lastPack = project.lastPack;
  // Авто-перевод сборок — разработчику и роли автора сборок.
  const developer = useAccount((account) => account.modpacks);
  const [panelOpen, setPanelOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** Решение для всей выборки ждёт подтверждения. */
  const [confirm, setConfirm] = useState<{
    decision: 'keep-native' | 'review' | 'retranslate';
    count: number;
    origin: HTMLElement;
  } | null>(null);
  const { descriptor } = useGame(gameId);
  // Словарь в карточке строки — как в редакторе: у игры он есть, сборка — на русский.
  const dictionary = descriptor.features.dictionary && project.language === DICTIONARY_LANGUAGE;
  /** Перевод термина — на место курсора в поле строки; поля на экране нет — в конец перевода. */
  const insertTerm = (key: string, text: string) => {
    const field = document.querySelector<HTMLTextAreaElement>(
      `textarea[data-key="${CSS.escape(key)}"]`,
    );
    if (field !== null) {
      field.focus({ preventScroll: true });
      if (document.execCommand('insertText', false, text)) return;
    }
    const base = state.selected?.key === key ? (state.selected.translation ?? '') : '';
    workspace.edit(key, base === '' || /\s$/.test(base) ? base + text : `${base} ${text}`);
    workspace.flush(key);
  };
  const trigger = useRef<HTMLButtonElement>(null);
  const [settingsFrom, setSettingsFrom] = useState<HTMLElement | null>(null);

  // Первая загрузка и новый скан — всё заново.
  const scannedAt = project.scan?.scannedAt;
  useEffect(() => {
    workspace.refresh();
    void changes.loadRevisions();
  }, [workspace, changes, scannedAt]);
  // Область и поиск у «Изменений» те же, что у строк.
  useEffect(() => {
    changes.setContext(state.scope, state.query);
  }, [changes, state.scope, state.query]);

  // Идёт перевод — перечитывать по ходу; закончился — ещё раз, с итогом.
  const job = project.job;
  const running = job !== null;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => workspace.refresh(), LIVE_REFRESH_MS);
    return () => {
      clearInterval(timer);
      workspace.refresh();
    };
  }, [workspace, running]);

  // Поиск — с паузой после ввода: выборка считается в main.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== workspace.store.get().query) workspace.setQuery(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [workspace, query]);

  const coverage = project.progress;
  const ready =
    coverage === null
      ? 0
      : coverage.translated + coverage.native + (job === null ? 0 : job.done - job.failed);
  const fraction = coverage === null || coverage.strings === 0 ? 0 : ready / coverage.strings;
  const queued = scopeCount(state.mods, state.scope);
  const scopeName =
    state.scope.kind === 'all'
      ? ws.scopeAll
      : state.scope.kind === 'category'
        ? ws.scopeCategory(state.scope.name ?? ws.noCategory)
        : ws.scopeMod(
            state.mods?.find((mod) => state.scope.kind === 'mod' && mod.index === state.scope.mod)
              ?.name ?? '',
          );
  // Решение для всей выборки — у фильтров, где оно одно: «Машинный» и «Устарело в модах».
  const bulk =
    state.filter === 'machine' && (state.counts?.machine ?? 0) > 0
      ? { decision: 'review' as const, count: state.counts?.machine ?? 0 }
      : state.filter === 'stale' && (state.counts?.stale ?? 0) > 0
        ? { decision: 'keep-native' as const, count: state.counts?.stale ?? 0 }
        : null;
  // Фильтр без строк не показывается (выбранный — виден, пока поиск или мод без таких строк);
  // опустевший от правок и решений сам уступает место «Всем».
  const filters = MODPACK_FILTERS.filter(
    (filter) => filter === 'all' || filter === state.filter || (state.counts?.[filter] ?? 0) > 0,
  );
  const emptied = state.emptied;
  useEffect(() => {
    if (!emptied) return undefined;
    // Пока человек печатает в строке, список не меняется у него под курсором.
    const typing = () => document.activeElement?.closest('textarea[data-key]') != null;
    if (!typing()) {
      workspace.setFilter('all');
      return undefined;
    }
    const onFocusOut = () => {
      requestAnimationFrame(() => {
        if (!typing() && workspace.store.get().emptied) workspace.setFilter('all');
      });
    };
    document.addEventListener('focusout', onFocusOut);
    return () => document.removeEventListener('focusout', onFocusOut);
  }, [emptied, workspace]);

  return (
    <div className="editor-root relative flex h-full flex-col">
      <div className="dot-field editor-dots" aria-hidden />
      <header className="editor-topbar flex h-[72px] flex-none">
        <div className="mp-topbar-side">
          <ExitButton anchor="modpack.exit" label={ws.back} onClick={props.onBack} />
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-4 px-5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-semibold text-fg">{project.name}</p>
            <p className="truncate font-mono text-caption text-fg-4" title={project.instance}>
              {project.instance}
            </p>
          </div>
          <Button
            className="tool-text-button max-w-[220px]"
            icon={<Tag {...ICON_SM} />}
            title={ws.packSettings.title}
            {...lessonAnchor('modpack.packName')}
            disabled={scanProgress !== undefined || packProgress !== undefined}
            onClick={(event) => setSettingsFrom(event.currentTarget)}
          >
            <span className="truncate">{project.pack.name}</span>
          </Button>
          {scanProgress !== undefined ? (
            <TopbarProgress
              label={
                scanProgress.phase === null
                  ? t.modpacks.preparing
                  : (t.modpacks.phases[scanProgress.phase] ?? scanProgress.phase)
              }
              counter={
                scanProgress.phase === 'paks' && scanProgress.total > 0
                  ? `${scanProgress.done} / ${scanProgress.total}`
                  : null
              }
              value={
                scanProgress.phase === 'paks' && scanProgress.total > 0
                  ? scanProgress.done / scanProgress.total
                  : null
              }
              tone="game"
              cancel={t.modpacks.stopScan}
              onCancel={() => void actions.cancelScan(scanKeyOf(project))}
            />
          ) : (
            <Button
              className="tool-text-button"
              icon={<ScanSearch {...ICON_SM} />}
              {...lessonAnchor('modpack.rescan')}
              disabled={running || packProgress !== undefined}
              onClick={() => void actions.rescan(project)}
            >
              {t.modpacks.rescan}
            </Button>
          )}
          {packProgress !== undefined ? (
            <TopbarProgress
              label={
                packProgress.phase === null
                  ? packProgress.kind === 'install'
                    ? t.modpacks.pack.installing
                    : t.modpacks.pack.progress
                  : (t.modpacks.phases[packProgress.phase] ??
                    t.projects.phases[packProgress.phase] ??
                    packProgress.phase)
              }
              counter={null}
              value={packProgress.total > 0 ? packProgress.done / packProgress.total : null}
              tone="info"
              cancel={t.modpacks.pack.cancel}
              onCancel={() => void actions.cancelPack(project.id)}
            />
          ) : (
            <span
              title={
                lastPack === null
                  ? undefined
                  : t.modpacks.pack.last(lastPack.version, relativeTime(lastPack.at, language))
              }
            >
              <PackMenu
                install={project.kind === 'mo2'}
                modes={[]}
                labels={{
                  zip: { title: t.modpacks.pack.zip, text: t.modpacks.pack.zipText },
                  game: { title: t.modpacks.pack.mo2, text: t.modpacks.pack.mo2Text },
                }}
                disabled={scanProgress !== undefined}
                onPick={(target) =>
                  void (target === 'game' ? actions.install(project.id) : actions.pack(project.id))
                }
              />
            </span>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <ModList mods={state.mods} scope={state.scope} onScope={workspace.setScope} />
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex-none px-5 pt-4 pb-3">
            {developer && (
              <AutoTranslatePanel
                open={panelOpen}
                count={queued}
                countLabel={ws.queueLabel}
                note={ws.queueNote}
                caption={scopeName}
                onClose={(reason) => {
                  setPanelOpen(false);
                  if (reason === 'dismiss') trigger.current?.focus({ preventScroll: true });
                }}
                onStart={(choice) => void actions.translate(project.id, choice, state.scope)}
              />
            )}
            <div className="grid grid-cols-[minmax(150px,300px)_minmax(212px,1fr)_minmax(140px,320px)] items-center gap-4">
              <div className="editor-progress">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-overline text-fg-2 uppercase">
                    {ws.progress}
                  </span>
                  <span className="flex-none text-label font-semibold text-fg tabular-nums">
                    {ready.toLocaleString(language)} /{' '}
                    {(coverage?.strings ?? 0).toLocaleString(language)}
                  </span>
                </div>
                <ProgressBar
                  className="mt-2"
                  value={fraction}
                  tone={fraction === 1 ? 'success' : 'neutral'}
                  label={ws.progress}
                />
              </div>
              <ModpackTranslateSlot
                gameId={gameId}
                project={project}
                enabled={developer}
                open={panelOpen}
                queued={queued}
                onOpen={() => setPanelOpen(true)}
                triggerRef={trigger}
              />
              <label className="mat-field relative isolate flex h-10 w-full max-w-[320px] items-center gap-2.5 justify-self-end px-3.5">
                <span className="editor-frost" aria-hidden />
                <Search {...ICON_SM} className="flex-none text-fg-3" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      setQuery('');
                      event.currentTarget.blur();
                    }
                  }}
                  placeholder={ws.search}
                  className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-fg-3"
                />
              </label>
            </div>
            {hasRevisions && (
              <Segmented
                className="mt-3"
                label={ws.revision.title}
                value={view}
                onChange={setView}
                options={[
                  { value: 'rows', label: ws.views.rows },
                  { value: 'changes', label: ws.views.changes },
                ]}
              />
            )}
            {showChanges ? (
              <RevisionBar changes={changes} />
            ) : (
              <div className="filter-bar mt-3 flex-wrap" {...lessonAnchor('modpack.filters')}>
                {filters.map((filter) => (
                  <FilterChip
                    key={filter}
                    filter={filter}
                    active={state.filter === filter}
                    count={state.counts?.[filter] ?? null}
                    onClick={() => workspace.setFilter(filter)}
                  />
                ))}
                {bulk !== null && (
                  <Button
                    size="sm"
                    variant="tinted"
                    tone={bulk.decision === 'review' ? 'ai' : 'success'}
                    className="ml-auto"
                    icon={
                      bulk.decision === 'review' ? (
                        <UserCheck {...ICON_SM} />
                      ) : (
                        <PackageCheck {...ICON_SM} />
                      )
                    }
                    onClick={(event) =>
                      setConfirm({
                        decision: bulk.decision,
                        count: bulk.count,
                        origin: event.currentTarget,
                      })
                    }
                  >
                    {bulk.decision === 'review'
                      ? ws.decide.reviewAll(bulk.count)
                      : ws.decide.keepNativeAll(bulk.count)}
                  </Button>
                )}
              </div>
            )}
          </div>
          {state.error !== null && state.total === null ? (
            <EmptyState
              icon={<ScanSearch size={22} strokeWidth={1.6} />}
              title={
                isErrorCode(state.error, 'NOT_FOUND') ? ws.rescanNeeded : errorText(state.error, t)
              }
              {...(isErrorCode(state.error, 'NOT_FOUND') ? { text: ws.rescanNeededText } : {})}
              action={
                <Button
                  icon={<ScanSearch {...ICON_SM} />}
                  disabled={scanProgress !== undefined || running}
                  onClick={() => void actions.rescan(project)}
                >
                  {t.modpacks.rescan}
                </Button>
              }
              className="pt-16"
            />
          ) : showChanges ? (
            <ChangeList changes={changes} />
          ) : (
            <RowList
              workspace={workspace}
              onClearAll={(origin) => setConfirm({ decision: 'retranslate', count: 0, origin })}
              onReview={(key) =>
                void actions.decide(project.id, 'review', { keys: [key] }, () => {
                  workspace.refresh();
                })
              }
            />
          )}
        </section>
        {showChanges
          ? changesState.selected !== null && (
              <ChangeDetail
                change={changesState.selected}
                onClose={() => changes.select(null)}
                onShowRow={(key) => {
                  setView('rows');
                  setQuery(key);
                  workspace.focusKey(key);
                }}
              />
            )
          : state.selected !== null && (
              <RowDetail
                row={state.selected}
                mods={state.mods}
                onClose={() => workspace.select(null)}
                {...(dictionary
                  ? {
                      dictionary: {
                        gameId,
                        language: project.language,
                        onInsert: (text: string) => {
                          const key = state.selected?.key;
                          if (key !== undefined) insertTerm(key, text);
                        },
                      },
                    }
                  : {})}
                onDecide={(decision) => {
                  const key = state.selected?.key;
                  if (key !== undefined) {
                    void actions.decide(project.id, decision, { keys: [key] }, () => {
                      workspace.refresh();
                      void workspace.reloadSelected().catch(() => undefined);
                    });
                  }
                }}
              />
            )}
      </div>
      <PackSettings
        gameId={gameId}
        project={project}
        origin={settingsFrom}
        onClose={() => setSettingsFrom(null)}
      />
      <FloatingWindow
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        origin={confirm?.origin ?? null}
        size="sm"
        icon={
          confirm?.decision === 'review' ? (
            <UserCheck size={20} strokeWidth={1.6} />
          ) : confirm?.decision === 'retranslate' ? (
            <Trash2 size={20} strokeWidth={1.6} />
          ) : (
            <PackageCheck size={20} strokeWidth={1.6} />
          )
        }
        title={
          confirm?.decision === 'review'
            ? ws.decide.reviewTitle
            : confirm?.decision === 'retranslate'
              ? ws.decide.clearTitle
              : ws.decide.keepTitle
        }
        subtitle={scopeName}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>{t.common.cancel}</Button>
            <Button
              variant={confirm?.decision === 'retranslate' ? 'tinted' : 'primary'}
              tone={confirm?.decision === 'retranslate' ? 'danger' : 'neutral'}
              {...(confirm?.decision === 'retranslate' ? { icon: <Trash2 size={14} /> } : {})}
              onClick={() => {
                if (confirm === null) return;
                setConfirm(null);
                void actions.decide(
                  project.id,
                  confirm.decision,
                  { scope: state.scope, filter: state.filter, query: state.query.trim() },
                  () => workspace.refresh(),
                );
              }}
            >
              {confirm?.decision === 'retranslate' ? ws.decide.clear : ws.decide.apply}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">
          {confirm === null
            ? ''
            : confirm.decision === 'review'
              ? ws.decide.reviewText(confirm.count)
              : confirm.decision === 'retranslate'
                ? ws.decide.clearText
                : ws.decide.keepText(confirm.count)}
        </p>
      </FloatingWindow>
    </div>
  );
}

/** Ход операции в шапке вместо её кнопки: фаза, полоса и отмена. */
function TopbarProgress(props: {
  label: ReactNode;
  counter: string | null;
  value: number | null;
  tone: 'game' | 'info';
  cancel: string;
  onCancel: () => void;
}) {
  return (
    <div className="tool-button flex h-10 w-[220px] items-center gap-2 rounded-control pr-1 pl-3.5">
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-2 text-caption font-medium text-fg-2">
          <span className="truncate">{props.label}</span>
          {props.counter !== null && <span className="tabular">{props.counter}</span>}
        </span>
        <ProgressBar className="mt-1" tone={props.tone} value={props.value} />
      </span>
      <IconButton
        size="sm"
        label={props.cancel}
        icon={<X {...ICON_SM} />}
        onClick={props.onCancel}
      />
    </div>
  );
}

function FilterChip(props: {
  filter: ModpackFilter;
  active: boolean;
  count: number | null;
  onClick: () => void;
}) {
  const { t, language } = useLocale();
  return (
    <button
      type="button"
      aria-pressed={props.active}
      className={cx(
        'filter-chip',
        props.filter === 'failed' && 'filter-chip-danger',
        props.filter === 'machine' && 'filter-chip-ai',
      )}
      onClick={props.onClick}
    >
      {props.filter === 'machine' && <Sparkles size={12} />}
      {t.modpacks.ws.filters[props.filter]}
      {props.count !== null && (
        <span className="filter-chip-count">{props.count.toLocaleString(language)}</span>
      )}
    </button>
  );
}
