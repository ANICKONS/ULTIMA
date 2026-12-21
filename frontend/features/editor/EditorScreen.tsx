// Редактор перевода на основе компоновки 1.x: сверху выделенная панель инструментов с
// группами, слева колонка «Мод / Словарь / Проверка», справа прогресс, авто-перевод и поиск,
// фильтры, таблица строк и строка состояния. Поверхности нейтральные, без стекла.
import {
  CheckCheck,
  DoorClosed,
  DoorOpen,
  FileDown,
  FileUp,
  FileText,
  FolderOpen,
  Link2Off,
  PackageCheck,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import type { GameId } from '@shared/games';
import type { ProjectDocument } from '@shared/projects';
import { useGame } from '../../app/games';
import { openGame, setLeaveGuard } from '../../app/navigation';
import { updateSettings, useSettings } from '../../app/settings';
import { toast, toastError } from '../../app/toasts';
import { cx, ICON, ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { useModalOpen } from '../../design/layers/layers';
import { Button } from '../../design/primitives/Button';
import { Kbd, ProgressBar } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Tooltip } from '../../design/primitives/Tooltip';
import { Loader } from '../../design/primitives/Loader';
import { useLocale, useT } from '../../locales/i18n';
import { call, isErrorCode } from '../../platform/ipc';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import { useIntegration } from '../integration/integration-store';
import { LanguagePicker } from '../projects/LanguagePicker';
import { useProjectActions } from '../projects/project-actions';
import { cancelOp, revealOutput, usePacking } from '../projects/project-ops';
import { setActiveRow } from './active-row';
import { AutoTranslatePanel, AutoTranslateSlot } from './AutoTranslate';
import { useAutoTranslateStart } from './use-auto-translate-start';
import {
  isAutoTranslating,
  redoRequests,
  stopAutoTranslate,
  useAutoTranslate,
} from './auto-translate';
import { EditorSide } from './EditorPanel';
import { openPanelTab, usePanelTab } from './editor-panel';
import { MenuAuthorWindow, type MenuAuthorSource } from './MenuAuthorWindow';
import { PackMenu, type PackTarget } from './PackMenu';
import {
  cancelSessionLoad,
  openSession,
  releaseSession,
  saveSession,
  setBaseRevision,
  useSession,
} from './editor-session';
import type { EditorFilter, EditorStore, EditorSummary } from './editor-store';
import { StringTable, type FocusRequest } from './StringTable';
import { lessonAnchor } from '../lessons/anchors';
import { RichText } from '../lessons/RichText';

/** Что собирает редактор: архив (основной способ), копию DLL (MSC) или сразу в игру. */
type BuildKind = 'pack' | 'replace' | 'install';

export function EditorScreen(props: { gameId: GameId; projectId: string }) {
  const t = useT();
  const session = useSession();
  const actions = useProjectActions(props.gameId);
  const { gameId, projectId } = props;

  useEffect(() => {
    void openSession(gameId, projectId);
    return () => releaseSession(projectId);
  }, [gameId, projectId]);

  const failed = session?.projectId === projectId && session.phase === 'failed';
  useEffect(() => {
    if (!failed) return;
    actions.fail(session.error);
    openGame(gameId, 'projects');
  }, [failed]); // eslint-disable-line react-hooks/exhaustive-deps -- один раз на ошибку загрузки

  if (session?.projectId !== projectId || session.phase !== 'ready') {
    const phase = session?.projectId === projectId ? session.progress.phase : null;
    return (
      <div className="editor-root grid h-full place-items-center">
        <div className="mat-window settle-in w-[min(400px,calc(100vw-48px))] px-6 pt-7 pb-5">
          <Loader
            title={t.editor.loading}
            text={phase === null ? t.editor.loadingText : `${t.projects.phases[phase] ?? phase}…`}
          >
            <Button
              size="sm"
              variant="ghost"
              className="mt-5"
              icon={<X {...ICON_SM} />}
              onClick={() => {
                void cancelSessionLoad();
                openGame(gameId, 'projects');
              }}
            >
              {t.projects.cancel}
            </Button>
          </Loader>
        </div>
      </div>
    );
  }
  if (session.store === null || session.doc === null) return null;
  return (
    <EditorView gameId={gameId} projectId={projectId} store={session.store} doc={session.doc} />
  );
}

function useSummary(store: EditorStore): EditorSummary {
  return useSyncExternalStore(store.subscribe, store.getSummary);
}

function EditorView(props: {
  gameId: GameId;
  projectId: string;
  store: EditorStore;
  doc: ProjectDocument;
}) {
  const t = useT();
  const { gameId, projectId, store, doc } = props;
  const { descriptor } = useGame(gameId);
  const actions = useProjectActions(gameId);
  const modalOpen = useModalOpen();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query.trim());
  // Вкладка панели — в хранилище (урок «Редактор» открывает нужную); новый проект — с «Мода».
  const tab = usePanelTab();
  const setTab = openPanelTab;
  useLayoutEffect(() => openPanelTab('mod'), [projectId]);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [leave, setLeave] = useState<{ proceed: () => void } | null>(null);
  /** Уход во время авто-перевода: сначала спросить, остановить ли его. */
  const [leaveTranslating, setLeaveTranslating] = useState<{ proceed: () => void } | null>(null);
  /** Перед сборкой нашлись замечания: какую сборку подтвердить. */
  const [packCheck, setPackCheck] = useState<BuildKind | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const allowUnload = useRef(false);

  const save = useCallback(async (): Promise<boolean> => {
    try {
      await saveSession();
      return true;
    } catch (error) {
      toastError(error, t, t.editor.saveFailed);
      return false;
    }
  }, [t]);

  // Сборка и установка идут по сохранённому проекту: несохранённое сначала сохраняется.
  const build = async (kind: BuildKind) => {
    setPackCheck(null);
    if (store.isDirty() && !(await save())) return;
    const result =
      kind === 'install'
        ? await actions.install(projectId)
        : await actions.pack(projectId, kind === 'replace' ? 'replace' : null);
    if (result !== null) setBaseRevision(result.revision);
  };

  const startBuild = (kind: BuildKind) => {
    if (store.getSummary().counts.issues > 0) setPackCheck(kind);
    else void build(kind);
  };

  // Уход с несохранёнными правками: экран, крошки, кнопка закрытия окна и Alt+F4.
  useEffect(() => {
    setLeaveGuard((proceed) => {
      if (isAutoTranslating()) {
        setLeaveTranslating({ proceed });
        return true;
      }
      if (!store.isDirty()) return false;
      setLeave({ proceed });
      return true;
    });
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allowUnload.current || !store.isDirty()) return;
      event.preventDefault();
      setLeave({
        proceed: () => {
          allowUnload.current = true;
          void call('window:close', {});
        },
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      setLeaveGuard(null);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [store]);

  // Ctrl+S — сохранить, Ctrl+F — поиск. Пока открыто парящее окно, клавиши его.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalOpen || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.code === 'KeyS') {
        event.preventDefault();
        if (store.isDirty()) void save();
      } else if (event.code === 'KeyF') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, save, modalOpen]);

  // Строка панели «Словарь» — только в этом проекте.
  useEffect(() => () => setActiveRow(null), []);

  const focusRow = useCallback((key: string) => {
    setFocusRequest((previous) => ({ key, id: (previous?.id ?? 0) + 1 }));
  }, []);
  // Строки нет в списке: сброс поиска и фильтра, а строка меню — в части «Меню настроек».
  const onFocusMissing = useCallback(
    (key: string) => {
      setQuery('');
      store.setPart(store.getRow(key)?.menu == null ? 'mod' : 'menu');
      store.setFilter('all');
    },
    [store],
  );

  return (
    <div className="editor-root relative flex h-full flex-col">
      {/* Точечная сетка под стеклом — только в «Жидком стекле». */}
      <div className="dot-field editor-dots" aria-hidden />
      <TopBar
        gameId={gameId}
        projectId={projectId}
        store={store}
        doc={doc}
        xml={descriptor.features.xmlExchange}
        install={descriptor.features.install && doc.sample !== true}
        panelOpen={tab !== null}
        onSave={() => void save()}
        packModes={descriptor.packModes}
        onPack={(target) =>
          startBuild(target === 'game' ? 'install' : target === 'replace' ? 'replace' : 'pack')
        }
      />
      <div className="relative flex min-h-0 flex-1">
        <EditorSide
          store={store}
          doc={doc}
          features={descriptor.features}
          tab={tab}
          onTab={setTab}
          onFocusRow={focusRow}
        />
        <section className="flex min-w-0 flex-1 flex-col">
          <Controls
            gameId={gameId}
            projectId={projectId}
            autoTranslate={descriptor.features.autoTranslate}
            store={store}
            query={query}
            onQuery={setQuery}
            searchRef={searchRef}
            onIssues={() => setTab('checks')}
          />
          <StringTable
            store={store}
            query={deferredQuery}
            focusRequest={focusRequest}
            onFocusMissing={onFocusMissing}
          />
          <StatusBar store={store} />
        </section>
      </div>
      <FloatingWindow
        open={leaveTranslating !== null}
        onClose={() => setLeaveTranslating(null)}
        size="sm"
        icon={<Sparkles size={20} strokeWidth={1.6} />}
        title={t.editor.auto.leaveTitle}
        footer={
          <>
            <Button onClick={() => setLeaveTranslating(null)}>{t.editor.auto.leaveContinue}</Button>
            <Button
              variant="primary"
              onClick={() => {
                const proceed = leaveTranslating?.proceed;
                setLeaveTranslating(null);
                // Перевод сам сохраняет проект в конце; не вышло — обычное окно правок.
                void stopAutoTranslate().then(() => {
                  if (proceed === undefined) return;
                  if (store.isDirty()) setLeave({ proceed });
                  else proceed();
                });
              }}
            >
              {t.editor.auto.leaveStop}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">{t.editor.auto.leaveText}</p>
      </FloatingWindow>

      <FloatingWindow
        open={leave !== null}
        onClose={() => setLeave(null)}
        size="sm"
        icon={<Save size={20} strokeWidth={1.6} />}
        title={t.editor.leaveTitle}
        footer={
          <>
            <Button
              variant="ghost"
              tone="danger"
              className="mr-auto"
              onClick={() => {
                const proceed = leave?.proceed;
                setLeave(null);
                allowUnload.current = true;
                proceed?.();
              }}
            >
              {t.editor.leaveDiscard}
            </Button>
            <Button onClick={() => setLeave(null)}>{t.common.cancel}</Button>
            <Button
              variant="primary"
              icon={<Save {...ICON_SM} />}
              onClick={() => {
                const proceed = leave?.proceed;
                setLeave(null);
                void save().then((saved) => {
                  if (saved) proceed?.();
                });
              }}
            >
              {t.editor.leaveSave}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">{t.editor.leaveText(store.getMeta().name)}</p>
      </FloatingWindow>

      <FloatingWindow
        open={packCheck !== null}
        onClose={() => setPackCheck(null)}
        size="sm"
        icon={<TriangleAlert size={20} strokeWidth={1.6} />}
        title={t.editor.packCheckTitle}
        footer={
          <>
            <Button
              onClick={() => {
                setPackCheck(null);
                setTab('checks');
              }}
            >
              {t.editor.packCheckShow}
            </Button>
            <Button
              variant="primary"
              icon={<PackageCheck {...ICON_SM} />}
              onClick={() => void build(packCheck ?? 'pack')}
            >
              {t.editor.packAnyway}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">
          {t.editor.packCheckText(store.getSummary().counts.issues)}
        </p>
      </FloatingWindow>
    </div>
  );
}

/**
 * Группа инструментов 1.x: подпись капсом в разрыве верхней кромки рамки. Это fieldset с
 * legend: разрыв рисует браузер, поэтому подписи не нужен фон и она не «налипает» на рамку
 * ни на сплошном фоне, ни на стекле.
 */
export function ToolGroup(props: { label: string; children: ReactNode }) {
  return (
    <fieldset className="tool-group">
      <legend className="tool-group-label">{props.label}</legend>
      <div className="flex items-center gap-1.5">{props.children}</div>
    </fieldset>
  );
}

/** Выход из редактора: дверь открывается при наведении, подпись видна всегда. */
export function ExitButton(props: {
  onClick: () => void;
  label?: string;
  /** Метка для уроков: путь к другому экрану начинается с этой кнопки. */
  anchor?: 'editor.exit' | 'modpack.exit';
}) {
  const t = useT();
  return (
    <button
      type="button"
      className="tool-exit"
      onClick={props.onClick}
      {...(props.anchor === undefined ? {} : lessonAnchor(props.anchor))}
    >
      <span className="relative grid size-5 place-items-center">
        <DoorClosed size={18} strokeWidth={1.7} className="tool-exit-icon" data-icon="rest" />
        <DoorOpen size={18} strokeWidth={1.7} className="tool-exit-icon" data-icon="active" />
      </span>
      {props.label ?? t.editor.exit}
    </button>
  );
}

function TopBar(props: {
  gameId: GameId;
  projectId: string;
  store: EditorStore;
  doc: ProjectDocument;
  xml: boolean;
  /** У игры есть установка в игру: «Упаковать» открывает меню «архивом / в игру». */
  install: boolean;
  /** Боковая панель раскрыта: группы инструментов начинаются от её правой границы. */
  panelOpen: boolean;
  onSave: () => void;
  packModes: readonly string[];
  onPack: (target: PackTarget) => void;
}) {
  const t = useT();
  const { store, doc, gameId, projectId } = props;
  const summary = useSummary(store);
  const session = useSession();
  const integration = useIntegration(gameId);
  const packing = usePacking(projectId);
  const translating = useAutoTranslate(projectId);
  const canPack = integration.status === null || integration.status.canPack;

  const revealSource = () =>
    void call('projects:revealSource', { gameId, projectId }).catch(() => undefined);

  const exportXml = async () => {
    try {
      const { path } = await call('projects:exportStrings', {
        gameId,
        projectId,
        strings: store.exportStrings(),
      });
      toast({ tone: 'success', title: t.editor.exported, message: path });
    } catch (error) {
      if (!isErrorCode(error, 'ABORTED')) toastError(error, t);
    }
  };

  const importXml = async () => {
    try {
      const { fileName, strings } = await call('projects:importStrings', { gameId, projectId });
      const result = store.applyImported(strings);
      toast({
        tone: result.applied > 0 ? 'success' : 'info',
        title: t.editor.imported(result.applied),
        message: `${fileName} · ${t.editor.importedDetails(result.unchanged, result.unknown)}`,
      });
    } catch (error) {
      if (!isErrorCode(error, 'ABORTED')) toastError(error, t);
    }
  };

  return (
    <header className="editor-topbar flex h-[72px] flex-none">
      {/* Над боковой панелью — выход. Ширина идёт за панелью (56 + 316 px), поэтому группы
          инструментов начинаются ровно от её правой границы; свёрнутая — по ширине кнопки. */}
      <div className="topbar-side" data-open={props.panelOpen || undefined}>
        <ExitButton anchor="editor.exit" onClick={() => openGame(gameId, 'projects')} />
      </div>
      <div className="topbar-main flex min-w-0 flex-1 items-center gap-4 px-5">
        <ToolGroup label={t.editor.groups.tools}>
          <IconButton
            label={t.editor.revealSource}
            icon={<FolderOpen {...ICON} />}
            className="tool-button"
            tone="warning"
            hoverTone
            data-anim="tilt"
            disabled={doc.sourceMissing}
            onClick={revealSource}
          />
          <IconButton
            label={summary.dirty ? t.editor.saveHint : t.editor.savedHint}
            icon={<Save {...ICON} />}
            className="tool-button"
            tone="success"
            hoverTone
            data-anim="press"
            loading={session?.saving === true}
            disabled={!summary.dirty}
            onClick={props.onSave}
          />
        </ToolGroup>
        {props.xml && (
          <ToolGroup label={t.editor.groups.xml}>
            <Button
              className="tool-text-button topbar-fold-2"
              tone="success"
              hoverTone
              data-anim="down"
              title={t.editor.xmlImportHint}
              icon={<FileDown {...ICON_SM} />}
              onClick={() => void importXml()}
            >
              <span className="topbar-label">{t.editor.xmlImport}</span>
            </Button>
            <Button
              className="tool-text-button topbar-fold-2"
              tone="info"
              hoverTone
              data-anim="up"
              title={t.editor.xmlExportHint}
              icon={<FileUp {...ICON_SM} />}
              onClick={() => void exportXml()}
            >
              <span className="topbar-label">{t.editor.xmlExport}</span>
            </Button>
          </ToolGroup>
        )}
        <div className="flex-1" />
        <LanguagePicker
          variant="pill"
          value={summary.language}
          onChange={(code) => store.setLanguage(code)}
          label={t.editor.language}
          className="topbar-fold-2"
          disabled={translating !== null}
        />
        {packing === undefined ? (
          <PackMenu
            install={props.install}
            modes={props.packModes}
            {...(canPack
              ? {}
              : {
                  // Панель инструментов — на экране игры: туда, и она откроется сама.
                  onBlocked: () => {
                    requestIntegrationPanel('tools');
                    openGame(gameId, 'projects');
                  },
                })}
            onPick={props.onPack}
          />
        ) : (
          <div className="tool-button flex h-10 w-[210px] items-center gap-2 rounded-control pr-1 pl-3.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-caption font-medium text-fg-2">
                {packing.phase === null
                  ? packing.kind === 'install'
                    ? t.projects.installing
                    : t.projects.packing
                  : (t.projects.phases[packing.phase] ?? packing.phase)}
              </span>
              <ProgressBar
                className="mt-1"
                value={packing.total > 0 ? packing.done / packing.total : null}
                label={t.projects.packing}
              />
            </span>
            <IconButton
              size="sm"
              label={t.projects.cancel}
              icon={<X {...ICON_SM} />}
              onClick={() => void cancelOp(packing.opId)}
            />
          </div>
        )}
      </div>
    </header>
  );
}
const FILTERS: readonly EditorFilter[] = ['all', 'untranslated', 'bookmarked', 'machine', 'hidden'];

function Controls({
  gameId,
  projectId,
  autoTranslate,
  store,
  query,
  onQuery,
  searchRef,
  onIssues,
}: {
  gameId: GameId;
  projectId: string;
  autoTranslate: boolean;
  store: EditorStore;
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  onIssues: () => void;
}) {
  const t = useT();
  const summary = useSummary(store);
  // Пояснение о черновиках закрыли крестиком — больше не показываем (запомнено в настройках).
  const draftsNoteHidden = useSettings().onboarding.draftsNoteHidden;
  const fraction = summary.total > 0 ? summary.translated / summary.total : 0;
  const [panelOpen, setPanelOpen] = useState(false);
  /**
   * Панель открыта из «Перевести заново»: черновики ИИ этого фильтра ('scope') или одна
   * строка (её «Заново»). 
ull — обычный авто-перевод пустых строк.
   */
  const [redo, setRedo] = useState<readonly string[] | 'scope' | null>(null);
  // «Заново» у строки: панель открывается для неё.
  useEffect(
    () =>
      redoRequests.subscribe(() => {
        const request = redoRequests.get();
        if (request === null) return;
        redoRequests.set(null);
        setRedo(request.keys);
        setPanelOpen(true);
      }),
    [],
  );
  const redoKeys = () => (redo === 'scope' ? store.getScope() : (redo ?? []));
  /** Переводить и строки меню без кода перевода (по умолчанию — нет: пак остаётся виден). */
  const [withNoHandle, setWithNoHandle] = useState(false);
  const noHandleWaiting = summary.noHandle?.untranslated ?? 0;
  /** «Попросить автора»: кнопка, из которой окно выросло; `false` — окно закрыто. */
  const [authorFrom, setAuthorFrom] = useState<HTMLElement | false>(false);
  const closeAuthor = useCallback(() => setAuthorFrom(false), []);
  const authorSource = useMemo<MenuAuthorSource>(
    () => ({
      load: async () => (await call('projects:menuRequests', { gameId, projectId })).requests,
      save: async (owner) =>
        (await call('projects:saveMenuFile', { gameId, projectId, owner })).path,
      reveal: (path) => void revealOutput(path).catch(() => undefined),
    }),
    [gameId, projectId],
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const startTranslation = useAutoTranslateStart({
    gameId,
    projectId,
    store,
    language: summary.language,
    onShowChecks: onIssues,
    onShowDrafts: () => store.setFilter('machine'),
  });
  // Фильтр без строк не показывается, а опустевший (перевели, проверили, вернули последнюю
  // строку) сам уступает место «Всем».
  // Числа фильтров — в выбранной части: тексты мода или меню настроек.
  const view = summary.view;
  const filters = FILTERS.filter((filter) => filter === 'all' || view[filter] > 0);
  const emptied = summary.filter !== 'all' && view[summary.filter] === 0;
  useEffect(() => {
    if (!emptied) return undefined;
    // Пока человек печатает в строке, список не меняется у него под курсором: «Все» — когда
    // он уйдёт из поля.
    const typing = () => document.activeElement?.closest('textarea[data-key]') != null;
    if (!typing()) {
      store.setFilter('all');
      return undefined;
    }
    const onFocusOut = () => {
      requestAnimationFrame(() => {
        if (!typing() && store.getSummary().filter !== 'all') store.setFilter('all');
      });
    };
    document.addEventListener('focusout', onFocusOut);
    return () => document.removeEventListener('focusout', onFocusOut);
  }, [emptied, store]);
  return (
    <div className="flex-none px-5 pt-4 pb-3">
      {/* Панель авто-перевода раскрывается на уровне кнопки и сдвигает вниз прогресс, поиск и
          таблицу (просьба владельца: карточка не под ними, а они под ней). */}
      <AutoTranslatePanel
        open={panelOpen}
        {...(redo !== null
          ? {
              count: redo === 'scope' ? view.machine : store.getMachineUnits(redo).length,
              countLabel: t.editor.auto.redoLabel,
              caption: t.editor.auto.redoCaption,
              note: t.editor.auto.redoNote,
            }
          : {
              count: summary.counts.untranslated - (withNoHandle ? 0 : noHandleWaiting),
              ...(noHandleWaiting > 0
                ? {
                    noHandle: {
                      count: noHandleWaiting,
                      checked: withNoHandle,
                      onChange: setWithNoHandle,
                    },
                  }
                : {}),
            })}
        onClose={(reason) => {
          setPanelOpen(false);
          if (reason === 'dismiss') trigger.current?.focus({ preventScroll: true });
        }}
        onStart={(choice) =>
          startTranslation(choice, redo === null ? undefined : redoKeys(), withNoHandle)
        }
      />
      {/* Минимум у колонок: в узком окне с раскрытой панелью середине (авто-перевод) остаётся
          место под пилюлю, а не 0 px. */}
      <div className="grid grid-cols-[minmax(150px,300px)_minmax(212px,1fr)_minmax(140px,320px)] items-center gap-4">
        <div className="editor-progress" {...lessonAnchor('editor.progress')}>
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-overline text-fg-2 uppercase">
              {t.editor.progressLabel}
            </span>
            <span className="flex-none text-label font-semibold text-fg tabular-nums">
              {summary.translated} / {summary.total}
            </span>
          </div>
          <ProgressBar
            className="mt-2"
            value={fraction}
            tone={fraction === 1 ? 'success' : 'neutral'}
            label={t.editor.progressLabel}
          />
        </div>
        {/* Тающие линии по бокам «Авто-перевода» (пилюля-разделитель 1.x). */}
        <AutoTranslateSlot
          projectId={projectId}
          store={store}
          enabled={autoTranslate}
          open={panelOpen}
          onOpen={() => {
            setRedo(null);
            setPanelOpen(true);
          }}
          triggerRef={trigger}
        />
        <label
          className="mat-field relative isolate flex h-10 w-full max-w-[320px] items-center gap-2.5 justify-self-end px-3.5"
          {...lessonAnchor('editor.search')}
        >
          <span className="editor-frost" aria-hidden />
          <Search {...ICON_SM} className="flex-none text-fg-3" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onQuery('');
                event.currentTarget.blur();
              }
            }}
            placeholder={t.editor.search}
            className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-fg-3"
          />
          {query === '' ? (
            <Kbd>Ctrl F</Kbd>
          ) : (
            <button
              type="button"
              aria-label={t.editor.searchClear}
              className="grid size-6 place-items-center rounded-md text-fg-3 hover:bg-white/8 hover:text-fg"
              onClick={() => onQuery('')}
            >
              <X size={14} />
            </button>
          )}
        </label>
      </div>
      {/* У мода с меню настроек (MCM) — две части списка: тексты мода и меню. Вкладки частей и
          фильтры — одной пластиной (как панель вида на экране сборки): сверху части, под чертой —
          фильтры выбранной части. Без меню — только фильтры. */}
      <div className={summary.parts === null ? 'mt-3' : 'list-toolbar mt-3'}>
        {summary.parts !== null && (
          <div
            className="list-parts"
            role="tablist"
            aria-label={t.menu.partsLabel}
            {...lessonAnchor('editor.parts')}
          >
            <button
              type="button"
              role="tab"
              className="list-part"
              aria-selected={summary.part === 'mod'}
              title={t.menu.modTextsHint}
              onClick={() => store.setPart('mod')}
            >
              <FileText {...ICON_SM} />
              {t.menu.modTexts}
              <span className="list-part-count">{summary.parts.mod}</span>
            </button>
            <button
              type="button"
              role="tab"
              className="list-part"
              data-tone="menu"
              aria-selected={summary.part === 'menu'}
              title={t.menu.hint}
              onClick={() => store.setPart('menu')}
            >
              <SlidersHorizontal {...ICON_SM} className="menu-icon" />
              {t.menu.title}
              <span className="list-part-count">{summary.parts.menu}</span>
            </button>
            {/* Строки меню без кода перевода в файле меню мода: одна тихая строка справа, только
                в меню. Переведена хоть одна — янтарная: пак не будет виден в списке модов. */}
            {summary.part === 'menu' && summary.noHandle !== null && (
              <>
                <span className="flex-1" />
                <Tooltip label={t.menu.noHandle.hint}>
                  <span
                    className="list-note"
                    data-tone={summary.noHandle.translated > 0 ? 'warning' : undefined}
                  >
                    <Link2Off size={13} strokeWidth={2.1} aria-hidden />
                    <span className="truncate">
                      {summary.noHandle.translated > 0
                        ? t.menu.noHandle.hidden
                        : t.menu.noHandle.count(summary.noHandle.total)}
                    </span>
                  </span>
                </Tooltip>
                <button
                  type="button"
                  className="list-note-action"
                  title={t.menu.noHandle.askHint}
                  onClick={(event) => setAuthorFrom(event.currentTarget)}
                >
                  {t.menu.noHandle.ask}
                </button>
              </>
            )}
          </div>
        )}
        <div className="filter-bar" {...lessonAnchor('editor.filters')}>
          {' '}
          {filters.map((filter) => (
            <button
              key={filter}
              type="button"
              className="filter-chip"
              aria-pressed={summary.filter === filter}
              onClick={() => store.setFilter(filter)}
              // Строки авто-перевода — в цвете кнопки «Авто-перевод».
              data-tone={filter === 'machine' ? 'ai' : undefined}
              {...(filter === 'machine' ? lessonAnchor('editor.machine') : {})}
            >
              {t.editor.filters[filter]}
              <span className="filter-chip-count">{view[filter]}</span>
            </button>
          ))}
          <span className="flex-1" />
          {/* Под «Черновиками ИИ» — перевести заново то, что не понравилось (другим движком или
            моделью), и оставить весь список как есть. */}
          {autoTranslate && summary.filter === 'machine' && view.machine > 0 && (
            <button
              type="button"
              className="filter-chip filter-chip-ai"
              {...lessonAnchor('editor.redo')}
              onClick={() => {
                setRedo('scope');
                setPanelOpen(true);
              }}
            >
              <RotateCcw size={13} />
              {t.editor.redoMachine}
            </button>
          )}
          {summary.filter === 'machine' && view.machine > 0 && (
            <button
              type="button"
              className="filter-chip filter-chip-ai"
              {...lessonAnchor('editor.acceptAll')}
              onClick={() => {
                // Оставили все по ошибке — «Вернуть» в тосте вернёт их в авто-перевод.
                const drafts = store
                  .getScope()
                  .filter((key) => store.getRow(key)?.machine === true);
                const count = store.acceptMachine(drafts);
                if (count > 0) {
                  toast({
                    tone: 'success',
                    title: t.editor.acceptedAll(count),
                    action: { label: t.editor.undoAccept, run: () => store.restoreMachine(drafts) },
                  });
                }
              }}
            >
              <CheckCheck size={13} />
              {t.editor.acceptAll}
            </button>
          )}
          {summary.counts.issues + summary.counts.failed > 0 && (
            <button
              type="button"
              className="filter-chip filter-chip-danger"
              onClick={onIssues}
              {...lessonAnchor('editor.issues')}
            >
              <TriangleAlert size={13} />
              {t.editor.issues(summary.counts.issues + summary.counts.failed)}
            </button>
          )}
        </div>
      </div>
      {/* Что такое черновики и что с ними делать — прямо над списком. */}
      {summary.filter === 'machine' && view.machine > 0 && !draftsNoteHidden && (
        <div className="drafts-note" {...lessonAnchor('editor.draftsNote')}>
          <Sparkles size={14} strokeWidth={1.9} className="flex-none" aria-hidden />
          <p className="min-w-0 flex-1">
            <RichText text={t.editor.draft.note} />
          </p>
          <button
            type="button"
            className="drafts-note-close"
            aria-label={t.editor.draft.noteClose}
            title={t.editor.draft.noteClose}
            onClick={() =>
              void updateSettings({ onboarding: { draftsNoteHidden: true } }).catch(
                (error: unknown) => toastError(error, t),
              )
            }
          >
            <X size={14} />
          </button>
        </div>
      )}
      <MenuAuthorWindow
        open={authorFrom !== false}
        onClose={closeAuthor}
        origin={authorFrom === false ? null : authorFrom}
        source={authorSource}
      />
    </div>
  );
}

function StatusBar(props: { store: EditorStore }) {
  const t = useT();
  const { language } = useLocale();
  const summary = useSummary(props.store);
  const session = useSession();
  const savedAt =
    session?.savedAt == null
      ? null
      : new Date(session.savedAt).toLocaleTimeString(language, {
          hour: '2-digit',
          minute: '2-digit',
        });
  const state =
    session?.saving === true
      ? { tone: 'bg-fg-3', text: t.editor.saving }
      : summary.dirty
        ? { tone: 'bg-warning', text: t.editor.notSaved }
        : {
            tone: 'bg-success',
            text: savedAt === null ? t.editor.savedShort : t.editor.saved(savedAt),
          };
  return (
    <footer className="editor-status flex h-7 flex-none items-center gap-3 border-t border-line-subtle px-5 text-caption text-fg-2">
      <span className="flex items-center gap-2">
        <span className={cx('size-1.5 rounded-full', state.tone)} aria-hidden />
        {state.text}
      </span>
      <span className="flex-1" />
      <span className="hidden items-center gap-4 text-fg-3 lg:flex">
        <span>
          <Kbd>Ctrl ↓</Kbd> {t.editor.hintNextEmpty}
        </span>
        <span>
          <Kbd>Ctrl Shift C</Kbd> {t.editor.hintCopy}
        </span>
        <span>
          <Kbd>Ctrl S</Kbd> {t.editor.hintSave}
        </span>
      </span>
    </footer>
  );
}
