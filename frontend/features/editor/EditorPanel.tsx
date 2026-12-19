// Левая сторона редактора: полоса вкладок «Мод / Свои строки (MSC) / Словарь / Проверка» и
// сворачиваемая панель.
// Поля мода — карточки 1.x: цветная полоса и оттенок (заполнено — изумруд, пусто — янтарь),
// оригинал в своей рамке над полем перевода.
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronsLeft,
  CircleHelp,
  Copy,
  Hash,
  ListPlus,
  Package,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Type,
  UserRound,
} from 'lucide-react';
import { Fragment, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { GameFeatures } from '@shared/games';
import type { ProjectDocument, ProjectMeta } from '@shared/projects';
import { toast } from '../../app/toasts';
import { ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Button } from '../../design/primitives/Button';
import { EmptyState, PillDivider } from '../../design/primitives/Controls';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useT } from '../../locales/i18n';
import { CustomTab } from './CustomTab';
import { DictionaryTab } from './DictionaryTab';
import type { EditorStore } from './editor-store';
import { issueDetails, type IssueDetail } from './markup';
import { lessonAnchor } from '../lessons/anchors';

export type PanelTab = 'mod' | 'custom' | 'dictionary' | 'checks';

/**
 * Полоса вкладок слева (56 px) и панель рядом с ней. Клик по вкладке открывает панель,
 * по открытой — сворачивает её до полосы; содержимое уезжает вместе с панелью.
 */
export function EditorSide(props: {
  store: EditorStore;
  doc: ProjectDocument;
  features: GameFeatures;
  tab: PanelTab | null;
  onTab: (tab: PanelTab | null) => void;
  onFocusRow: (key: string) => void;
}) {
  const t = useT();
  const { store } = props;
  // Замечания к разметке и строки, которые авто-перевод не перевёл.
  const issues = useSyncExternalStore(store.subscribe, () => {
    const { counts } = store.getSummary();
    return counts.issues + counts.failed;
  });
  const customCount = useSyncExternalStore(store.subscribeCustom, () => store.getCustom().length);
  const [shown, setShown] = useState<PanelTab>(props.tab ?? 'mod');
  if (props.tab !== null && props.tab !== shown) setShown(props.tab);
  const tabs: { id: PanelTab; icon: ReactNode; badge?: number }[] = [
    { id: 'mod', icon: <Package size={18} strokeWidth={1.7} /> },
    ...(props.features.customStrings
      ? [{ id: 'custom' as const, icon: <ListPlus size={18} strokeWidth={1.7} /> }]
      : []),
    { id: 'dictionary', icon: <BookOpen size={18} strokeWidth={1.7} /> },
    {
      id: 'checks',
      icon: <ShieldCheck size={18} strokeWidth={1.7} />,
      ...(issues > 0 ? { badge: issues } : {}),
    },
  ];
  return (
    <aside className="flex flex-none" {...lessonAnchor('editor.side')}>
      <nav className="editor-rail" aria-label={t.editor.panel.label}>
        {tabs.map((item) => (
          <Tooltip key={item.id} label={t.editor.panel[item.id]} side="right">
            <button
              type="button"
              className="rail-tab"
              aria-label={t.editor.panel[item.id]}
              aria-pressed={props.tab === item.id}
              onClick={() => props.onTab(props.tab === item.id ? null : item.id)}
              {...(item.id === 'dictionary'
                ? lessonAnchor('editor.tab.dictionary')
                : item.id === 'checks'
                  ? lessonAnchor('editor.tab.checks')
                  : {})}
            >
              {item.icon}
              {item.badge !== undefined && (
                <span className="rail-badge">{item.badge > 99 ? '99+' : item.badge}</span>
              )}
            </button>
          </Tooltip>
        ))}
      </nav>
      <div
        className="editor-panel"
        data-open={props.tab !== null || undefined}
        aria-hidden={props.tab === null}
        inert={props.tab === null}
      >
        <div className="editor-panel-body flex flex-col">
          {/* Шапка категории: значок в цвете раздела, название и короткая сводка. */}
          <div
            className="panel-head"
            data-tab={shown}
            data-alert={(shown === 'checks' && issues > 0) || undefined}
          >
            <span className="panel-head-icon">{tabs.find((item) => item.id === shown)?.icon}</span>
            <span className="min-w-0 flex-1">
              <h2 className="truncate text-body font-semibold text-fg">{t.editor.panel[shown]}</h2>
              <p className="truncate text-caption text-fg-3">
                {shown === 'mod'
                  ? t.editor.panel.modHint
                  : shown === 'custom'
                    ? t.editor.panel.customHint(customCount)
                    : shown === 'dictionary'
                      ? t.editor.panel.dictionaryHint
                      : issues > 0
                        ? t.editor.checks.summary(issues)
                        : t.editor.checks.none}
              </p>
            </span>
            <button
              type="button"
              className="grid size-7 flex-none place-items-center rounded-md text-fg-3 transition-colors hover:bg-white/6 hover:text-fg"
              aria-label={t.editor.panel.collapse}
              title={t.editor.panel.collapse}
              onClick={() => props.onTab(null)}
            >
              <ChevronsLeft size={16} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-6 [scrollbar-gutter:stable]">
            {shown === 'mod' ? (
              <ModTab store={store} doc={props.doc} features={props.features} />
            ) : shown === 'custom' ? (
              <CustomTab store={store} />
            ) : shown === 'dictionary' ? (
              <DictionaryTab gameId={props.doc.project.gameId} store={store} />
            ) : (
              <ChecksTab store={store} onFocusRow={props.onFocusRow} />
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
function ModTab(props: { store: EditorStore; doc: ProjectDocument; features: GameFeatures }) {
  const t = useT();
  const meta: ProjectMeta = useSyncExternalStore(props.store.subscribeMeta, props.store.getMeta);
  const { original } = props.doc;
  /** Кнопка, из которой вырастает окно подтверждения; `null` — окно закрыто. */
  const [regenerating, setRegenerating] = useState<HTMLElement | null>(null);
  const set = (patch: Partial<ProjectMeta>) => props.store.setMeta(patch);
  const filled = (value: string) => value.trim() !== '';

  return (
    <div className="space-y-3 pt-2">
      <MetaCard icon={<Type {...ICON_SM} />} label={t.editor.mod.name} filled={filled(meta.name)}>
        <Original>{original.name}</Original>
        <input
          className="meta-input"
          value={meta.name}
          maxLength={200}
          aria-label={t.editor.mod.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </MetaCard>
      <MetaCard
        icon={<UserRound {...ICON_SM} />}
        label={t.editor.mod.author}
        filled={filled(meta.author)}
      >
        <Original>{original.author}</Original>
        <input
          className="meta-input"
          value={meta.author}
          maxLength={200}
          aria-label={t.editor.mod.author}
          onChange={(event) => set({ author: event.target.value })}
        />
      </MetaCard>
      {props.features.modUuid && (
        <MetaCard
          icon={<Hash {...ICON_SM} />}
          label={t.editor.mod.uuid}
          filled
          help={t.editor.mod.uuidHint}
          action={
            <button
              type="button"
              className="meta-action"
              onClick={(event) => setRegenerating(event.currentTarget)}
            >
              <RefreshCw size={12} strokeWidth={2} />
              {t.editor.mod.regenerate}
            </button>
          }
        >
          <div className="meta-input flex items-center gap-2 pr-1.5">
            <span className="min-w-0 flex-1 truncate font-mono text-label">{meta.uuid}</span>
            <button
              type="button"
              className="grid size-7 flex-none place-items-center rounded-md text-fg-3 transition-colors hover:bg-white/8 hover:text-fg"
              aria-label={t.editor.mod.copy}
              title={t.editor.mod.copy}
              onClick={() =>
                void navigator.clipboard
                  .writeText(meta.uuid)
                  .then(() => toast({ tone: 'success', title: t.editor.mod.copied }))
              }
            >
              <Copy size={14} />
            </button>
          </div>
        </MetaCard>
      )}

      <div className="pt-3">
        <PillDivider icon={<ScrollText {...ICON_SM} />}>
          {t.editor.mod.descriptionSection}
        </PillDivider>
      </div>
      <MetaCard
        icon={<ScrollText {...ICON_SM} />}
        label={t.editor.mod.description}
        filled={filled(meta.description)}
      >
        {original.description.trim() !== '' && (
          <Original expandable>{original.description}</Original>
        )}
        <textarea
          className="meta-input min-h-[96px] resize-none py-2.5 [field-sizing:content]"
          value={meta.description}
          maxLength={4000}
          aria-label={t.editor.mod.description}
          onChange={(event) => set({ description: event.target.value })}
        />
      </MetaCard>

      <FloatingWindow
        open={regenerating !== null}
        onClose={() => setRegenerating(null)}
        origin={regenerating}
        size="sm"
        icon={<RefreshCw size={20} strokeWidth={1.6} />}
        title={t.editor.mod.regenerateTitle}
        footer={
          <>
            <Button onClick={() => setRegenerating(null)}>{t.common.cancel}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setRegenerating(null);
                set({ uuid: crypto.randomUUID() });
              }}
            >
              {t.editor.mod.regenerateConfirm}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">{t.editor.mod.regenerateText}</p>
      </FloatingWindow>
    </div>
  );
}

function MetaCard(props: {
  icon: ReactNode;
  label: string;
  filled: boolean;
  help?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="meta-card" data-state={props.filled ? 'ok' : 'empty'}>
      <header className="mb-2.5 flex min-h-6 items-center gap-2">
        <span className="meta-card-label">
          {props.icon}
          {props.label}
        </span>
        {props.help !== undefined && (
          <Tooltip label={<span className="block max-w-[240px]">{props.help}</span>}>
            <CircleHelp size={14} className="text-fg-3" aria-label={props.help} />
          </Tooltip>
        )}
        <span className="flex-1" />
        {props.action}
      </header>
      <div className="space-y-2">{props.children}</div>
    </section>
  );
}

/**
 * Значение оригинального мода — в своей рамке, над полем перевода. Длинное описание
 * свёрнуто до трёх строк и разворачивается по кнопке.
 */
function Original(props: { expandable?: boolean; children: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const empty = props.children.trim() === '';
  const long =
    props.expandable === true &&
    (props.children.length > 140 || props.children.split('\n').length > 3);
  if (!long) {
    return (
      <p
        className={
          props.expandable === true ? 'meta-original whitespace-pre-wrap' : 'meta-original truncate'
        }
        title={empty ? undefined : props.children}
        data-empty={empty || undefined}
      >
        {empty ? t.editor.mod.originalEmpty : props.children}
      </p>
    );
  }
  return (
    <div className="meta-original">
      <p className={open ? 'whitespace-pre-wrap' : 'line-clamp-3 whitespace-pre-wrap'}>
        {props.children}
      </p>
      <button
        type="button"
        className="meta-expand"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown
          size={13}
          className={open ? 'rotate-180 transition-transform' : 'transition-transform'}
        />
        {open ? t.editor.mod.collapse : t.editor.mod.expand}
      </button>
    </div>
  );
}
const MAX_ISSUES_SHOWN = 300;

function ChecksTab(props: { store: EditorStore; onFocusRow: (key: string) => void }) {
  const t = useT();
  const { store } = props;
  useSyncExternalStore(store.subscribe, () => store.getSummary().issuesVersion);
  const keys = store.getIssueKeys();
  if (keys.length === 0) {
    return (
      <EmptyState
        quiet
        icon={<ShieldCheck size={24} strokeWidth={1.5} />}
        title={t.editor.checks.none}
        text={t.editor.checks.noneText}
        className="pt-12"
      />
    );
  }
  const checks = t.editor.checks;
  /** Элементы разметки — в цвете их подсветки в строках, через запятую. */
  const tokens = (kind: 'placeholder' | 'lstag' | 'break' | 'tag', items: readonly string[]) =>
    items.map((item, index) => (
      <Fragment key={`${item}-${index}`}>
        {index > 0 && ', '}
        <span className={`tok-${kind} check-token`}>{kind === 'lstag' ? `«${item}»` : item}</span>
      </Fragment>
    ));
  const lines = (detail: IssueDetail): ReactNode[] => {
    if (detail.code === 'breaks') {
      return [`${checks.inTranslation} ${checks.count(detail.actual, detail.expected)}`];
    }
    const kind =
      detail.code === 'placeholders' ? 'placeholder' : detail.code === 'lstag' ? 'lstag' : 'tag';
    const result: ReactNode[] = [];
    if (detail.missing.length > 0) {
      result.push(
        <>
          {checks.missingPrefix} {tokens(kind, detail.missing)}
        </>,
      );
    }
    if (detail.extra.length > 0) {
      result.push(
        detail.code === 'lstag' ? (
          <>
            {checks.lstagExtraPrefix} {tokens(kind, detail.extra)} {checks.lstagExtraNote}
          </>
        ) : (
          <>
            {checks.extraPrefix} {tokens(kind, detail.extra)}
          </>
        ),
      );
    }
    if (detail.code === 'lstag' && detail.empty.length > 0) {
      result.push(
        <>
          {checks.emptyPrefix} {tokens(kind, detail.empty)} {checks.emptyNote}
        </>,
      );
    }
    if (detail.code === 'lstag' && detail.closing !== null) {
      result.push(
        <>
          {checks.closingPrefix} <span className="tok-lstag check-token">{'</LSTag>'}</span>:{' '}
          {checks.count(detail.closing.actual, detail.closing.expected)}
        </>,
      );
    }
    return result;
  };
  return (
    <ul className="space-y-2.5">
      {keys.slice(0, MAX_ISSUES_SHOWN).map((key) => {
        const row = store.getRow(key);
        if (row === undefined) return null;
        return (
          <li key={key}>
            <button
              type="button"
              onClick={() => props.onFocusRow(key)}
              className="check-card group"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-label font-semibold text-fg">{checks.line(row.number)}</span>
                <span className="check-go">
                  {checks.go}
                  <ArrowRight size={13} />
                </span>
              </span>
              <span className="mt-2 block space-y-1.5">
                {row.failure !== null && (
                  <span className="check-line">
                    <span className="check-code" data-kind="machine">
                      {t.editor.auto.failureCode}
                    </span>
                    <span className="min-w-0 text-label text-fg-2">
                      {t.editor.auto.failure[row.failure]}
                    </span>
                  </span>
                )}
                {issueDetails(row.original, row.text).map((detail) => (
                  <span key={detail.code} className="check-line">
                    <span className="check-code" data-kind={detail.code}>
                      {checks.codes[detail.code]}
                    </span>
                    <span className="min-w-0 text-label text-fg-2">
                      {lines(detail).map((line, index) => (
                        <Fragment key={index}>
                          {index > 0 && '; '}
                          {line}
                        </Fragment>
                      ))}
                    </span>
                  </span>
                ))}
              </span>
            </button>
          </li>
        );
      })}
      {keys.length > MAX_ISSUES_SHOWN && (
        <li className="pt-1 text-center text-label text-fg-3">
          {checks.more(keys.length - MAX_ISSUES_SHOWN)}
        </li>
      )}
    </ul>
  );
}
