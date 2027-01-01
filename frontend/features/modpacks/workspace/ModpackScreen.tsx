// Экран сборки: моды по категориям слева, строки с фильтрами в центре, сверка выбранной
// строки справа. Сверху — скан, сборка пака (в архив или сразу в MO2) и авто-перевод (движок
// выбирается той же панелью, что в редакторе; переводится выбранная слева область). Черновики
// ИИ — как в редакторе: фильтр «Авто-перевод», «Перевести заново» и «Оставить все» (с «Вернуть»
// в тосте), у строки — «Оставить» и «Заново». Скан, сборка и перевод живут в main: экран
// только показывает их ход и перечитывает строки.
import { PackageCheck, Pencil, ScanSearch, Search, Tag, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { FloatingWindow } from '../../../design/layers/FloatingWindow';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { GameId } from '@shared/games';
import { isQueueFilter } from '@shared/modpacks';
import type { ModpackMod, ModpackScope, ModpackSummary } from '@shared/modpacks';
import { useGame } from '../../../app/games';
import { openGame } from '../../../app/navigation';
import { errorText, toastError } from '../../../app/toasts';
import { isErrorCode } from '../../../platform/ipc';
import { ICON_SM } from '../../../design/cx';
import { Button } from '../../../design/primitives/Button';
import { EmptyState, ProgressBar } from '../../../design/primitives/Controls';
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
import { RowList, type RowHandlers } from './RowList';
import { ChangeDetail } from './ChangeDetail';
import { ChangeList } from './ChangeList';
import { createChanges, type Changes } from './changes-store';
import { PackSettings } from './PackSettings';
import { ListActions } from './ListActions';
import { fallbackOf } from './views';
import { ViewBar } from './ViewBar';
import { activeWorkspace, createWorkspace, type Workspace } from './workspace-store';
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

function modsInScope(mods: readonly ModpackMod[] | null, scope: ModpackScope): ModpackMod[] {
  return (mods ?? []).filter((mod) =>
    scope.kind === 'all'
      ? true
      : scope.kind === 'menu'
        ? scope.mod === null || mod.index === scope.mod
        : scope.kind === 'mod'
          ? mod.index === scope.mod
          : mod.category === scope.name,
  );
}

function scopeCount(mods: readonly ModpackMod[] | null, scope: ModpackScope): number {
  // Меню модов: очередь строк меню всех модов или одного.
  return modsInScope(mods, scope).reduce(
    (sum, mod) => sum + (scope.kind === 'menu' ? (mod.menu?.queued ?? 0) : mod.queued),
    0,
  );
}

/** Строки меню без кода перевода в очереди области: авто-перевод берёт их, только если попросили. */
function scopeNoHandle(mods: readonly ModpackMod[] | null, scope: ModpackScope): number {
  return modsInScope(mods, scope).reduce((sum, mod) => sum + (mod.menu?.noHandle ?? 0), 0);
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
  // Уроки читают выбранный фильтр и числа открытого экрана.
  useEffect(() => {
    activeWorkspace.set(workspace);
    return () => {
      if (activeWorkspace.get() === workspace) activeWorkspace.set(null);
    };
  }, [workspace]);
  // Правка не сохранилась — тост (одна ошибка — один тост).
  const saveError = state.saveError;
  useEffect(() => {
    if (saveError !== null) toastError(saveError.error, t);
  }, [saveError, t]);
  const changes = useMemo<Changes>(() => createChanges(gameId, project.id), [gameId, project.id]);
  const changesState = useSyncExternalStore(changes.store.subscribe, changes.store.get);
  const [view, setView] = useState<'rows' | 'changes'>('rows');
  /**
   * Подробности строки справа открыты: нажатие на строку или фокус в её поле открывает их
   * (просьба владельца: так удобнее). Крестик закрывает панель до следующей строки, строка
   * остаётся выбранной; стрелки в списке выбор меняют, а панель не открывают.
   */
  const [detailOpen, setDetailOpen] = useState(false);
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
  /**
   * Панель открыта из «Перевести заново»: черновики ИИ выборки экрана (`'selection'`) или одна
   * строка (её «Заново»); `null` — обычный авто-перевод очереди.
   */
  const [redo, setRedo] = useState<{ key: string; failed: boolean } | 'selection' | null>(null);
  /**
   * Панель открыта из «Исправить с ИИ»: строки с ошибкой выборки экрана (`'selection'`) или одна
   * строка. Открыта одна из двух: «Перевести заново» или «Исправить с ИИ».
   */
  const [repair, setRepair] = useState<{ key: string } | 'selection' | null>(null);
  const [query, setQuery] = useState('');
  /** Решение для всей выборки ждёт подтверждения. */
  const [confirm, setConfirm] = useState<{
    decision: 'keep-native' | 'retranslate';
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
  /**
   * Открыта вкладка «Нужен перевод» (или её уточнение): авто-перевод берёт то, что видно в
   * списке, — уточнение и поиск. На других вкладках — вся очередь области.
   */
  const counts = state.counts;
  const queueView =
    isQueueFilter(state.filter) && counts !== null
      ? { filter: state.filter, query: state.query.trim(), counts }
      : null;
  const queued =
    queueView === null ? scopeCount(state.mods, state.scope) : queueView.counts[queueView.filter];
  /** Переводить и строки меню без кода перевода (по умолчанию — нет: пак остаётся виден). */
  const [withNoHandle, setWithNoHandle] = useState(false);
  const noHandleQueued =
    queueView === null ? scopeNoHandle(state.mods, state.scope) : queueView.counts.noHandle;
  const scope = state.scope;
  const scopeModName =
    scope.kind === 'mod' || (scope.kind === 'menu' && scope.mod !== null)
      ? (state.mods?.find((mod) => mod.index === scope.mod)?.name ?? '')
      : '';
  const scopeName =
    scope.kind === 'all'
      ? ws.scopeAll
      : scope.kind === 'category'
        ? ws.scopeCategory(scope.name ?? ws.noCategory)
        : scope.kind === 'menu'
          ? scope.mod === null
            ? ws.scopeMenu
            : ws.scopeModMenu(scopeModName)
          : ws.scopeMod(scopeModName);
  // Подпись очереди: область, уточнение и поиск, если они сужают очередь.
  const queueCaption =
    queueView === null
      ? scopeName
      : [
          scopeName,
          ...(queueView.filter === 'queued' ? [] : [ws.filters[queueView.filter]]),
          ...(queueView.query === '' ? [] : [ws.queueSearch(queueView.query)]),
        ].join(' · ');
  // Черновики ИИ на экране: под уточнением «Авто-перевод» — перевести заново и оставить все.
  const drafts = state.filter === 'machine' ? (state.counts?.machine ?? 0) : 0;
  const selection = () => ({
    scope: state.scope,
    filter: state.filter,
    query: state.query.trim(),
  });
  const refreshRows = () => workspace.refresh();
  const handlers: RowHandlers = {
    onDecide: (key, decision) =>
      void actions.decide(project.id, decision, { keys: [key] }, refreshRows),
    onRedo:
      developer && !running
        ? (key, failed) => {
            setRepair(null);
            setRedo({ key, failed });
            setPanelOpen(true);
          }
        : undefined,
    onRepair:
      developer && !running
        ? (key) => {
            setRedo(null);
            setRepair({ key });
            setPanelOpen(true);
          }
        : undefined,
  };
  // Опустевшее от правок и решений уточнение уступает место своей вкладке, вкладка — «Всем».
  const emptied = state.emptied;
  useEffect(() => {
    if (!emptied) return undefined;
    const fallback = () => workspace.setFilter(fallbackOf(workspace.store.get().filter));
    // Пока человек печатает в строке, список не меняется у него под курсором.
    const typing = () => document.activeElement?.closest('textarea[data-key]') != null;
    if (!typing()) {
      fallback();
      return undefined;
    }
    const onFocusOut = () => {
      requestAnimationFrame(() => {
        if (!typing() && workspace.store.get().emptied) fallback();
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
          {/* Пак перевода — подписан, чтобы не путать со вторым заголовком; карандаш — правка. */}
          <Button
            className="tool-text-button max-w-[260px]"
            icon={<Tag {...ICON_SM} />}
            title={`${ws.packSettings.title}: ${ws.packSettings.subtitle.toLowerCase()}`}
            {...lessonAnchor('modpack.packName')}
            disabled={scanProgress !== undefined || packProgress !== undefined}
            onClick={(event) => setSettingsFrom(event.currentTarget)}
          >
            <span className="truncate">{ws.pack(project.pack.name)}</span>
            <Pencil size={12} className="flex-none text-fg-3" />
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
                {...(repair !== null
                  ? {
                      // Исправление, а не перевод: заголовок, пункты и кнопка панели — свои.
                      mode: 'repair' as const,
                      count: repair === 'selection' ? (state.counts?.repairable ?? 0) : 1,
                      countLabel: ws.repair.label,
                      ...(repair === 'selection' ? { caption: scopeName } : {}),
                      note: ws.repair.note,
                    }
                  : redo === null
                    ? {
                        count: queued - (withNoHandle ? 0 : noHandleQueued),
                        countLabel: ws.queueLabel,
                        note: ws.queueNote,
                        caption: queueCaption,
                        ...(noHandleQueued > 0
                          ? {
                              noHandle: {
                                count: noHandleQueued,
                                checked: withNoHandle,
                                onChange: setWithNoHandle,
                              },
                            }
                          : {}),
                      }
                    : redo !== 'selection' && redo.failed
                      ? // Неудачная строка — не черновик: обычные слова очереди.
                        { count: 1, countLabel: ws.queueLabel, caption: scopeName }
                      : {
                          count: redo === 'selection' ? drafts : 1,
                          countLabel: t.editor.auto.redoLabel,
                          caption: t.editor.auto.redoCaption,
                          note: t.editor.auto.redoNote,
                        })}
                onClose={(reason) => {
                  setPanelOpen(false);
                  if (reason === 'dismiss') trigger.current?.focus({ preventScroll: true });
                }}
                onStart={(choice) =>
                  void actions.translate(
                    project.id,
                    choice,
                    state.scope,
                    redo === null
                      ? undefined
                      : redo === 'selection'
                        ? selection()
                        : { keys: [redo.key] },
                    repair === null
                      ? undefined
                      : repair === 'selection'
                        ? selection()
                        : { keys: [repair.key] },
                    withNoHandle,
                    redo === null && repair === null && queueView !== null
                      ? { filter: queueView.filter, query: queueView.query }
                      : undefined,
                  )
                }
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
                onOpen={() => {
                  setRedo(null);
                  setRepair(null);
                  setPanelOpen(true);
                }}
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
            <ViewBar
              filter={state.filter}
              counts={state.counts}
              changesView={showChanges}
              changes={hasRevisions ? changes : null}
              changesCount={changesState.counts?.all ?? null}
              onFilter={(filter) => workspace.setFilter(filter)}
              onChanges={(open) => setView(open ? 'changes' : 'rows')}
              scope={state.scope}
              mods={state.mods}
              onScope={workspace.setScope}
            />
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
              handlers={handlers}
              onClearAll={(origin) => setConfirm({ decision: 'retranslate', count: 0, origin })}
              onOpenDetail={() => setDetailOpen(true)}
              actions={
                <ListActions
                  filter={state.filter}
                  counts={state.counts}
                  canRedo={developer && !running}
                  onRedoAll={() => {
                    setRepair(null);
                    setRedo('selection');
                    setPanelOpen(true);
                  }}
                  onRepairAll={() => {
                    setRedo(null);
                    setRepair('selection');
                    setPanelOpen(true);
                  }}
                  onKeepDrafts={() => void actions.keepDrafts(project.id, selection(), refreshRows)}
                  onFixAll={() =>
                    void actions.fix(project.id, selection(), refreshRows, () => {
                      setView('rows');
                      workspace.setFilter('fixed');
                    })
                  }
                  onKeepNativeAll={(origin) =>
                    setConfirm({
                      decision: 'keep-native',
                      count: state.counts?.stale ?? 0,
                      origin,
                    })
                  }
                />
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
                  setDetailOpen(true);
                  setQuery(key);
                  workspace.focusKey(key);
                }}
              />
            )
          : detailOpen &&
            state.selected !== null && (
              <RowDetail
                row={state.selected}
                mods={state.mods}
                modpack={{ gameId, id: project.id }}
                onClose={() => setDetailOpen(false)}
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
                onUseEarlier={(text) => {
                  const key = state.selected?.key;
                  if (key === undefined) return;
                  workspace.edit(key, text);
                  workspace.flush(key);
                }}
                {...(handlers.onRepair === undefined
                  ? {}
                  : {
                      onRepair: () => {
                        const row = state.selected;
                        if (row !== null) handlers.onRepair?.(row.key);
                      },
                    })}
                {...(handlers.onRedo === undefined
                  ? {}
                  : {
                      onRedo: () => {
                        const row = state.selected;
                        if (row !== null) handlers.onRedo?.(row.key, row.state === 'failed');
                      },
                    })}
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
          confirm?.decision === 'retranslate' ? (
            <Trash2 size={20} strokeWidth={1.6} />
          ) : (
            <PackageCheck size={20} strokeWidth={1.6} />
          )
        }
        title={confirm?.decision === 'retranslate' ? ws.decide.clearTitle : ws.decide.keepTitle}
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
                void actions.decide(project.id, confirm.decision, selection(), refreshRows);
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
