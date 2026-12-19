// «Словарь» игры: официальные термины, собранные из файлов игры на этом компьютере, и свои.
// Свой термин заменяет официальный. Авто-перевод передаёт термины строки ИИ, а строку, которая
// целиком — термин, переводит сразу.
import {
  BookOpenText,
  Check,
  FileDown,
  FileUp,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DictionaryEntry, DictionaryStatus } from '@shared/dictionary';
import type { GameId } from '@shared/games';
import { toast, toastError } from '../../app/toasts';
import { cx, ICON, ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Badge, EmptyState, ProgressBar } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Spinner } from '../../design/primitives/Spinner';
import { useLocale } from '../../locales/i18n';
import { call, isErrorCode, IpcError } from '../../platform/ipc';
import type { Messages } from '../../locales/ru';
import { useIntegration } from '../integration/integration-store';
import { formatDateTime } from '../../shared/format';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import {
  buildDictionary,
  DICTIONARY_LANGUAGE,
  exportDictionary,
  importDictionary,
  refreshDictionary,
  removeTerm,
  saveTerm,
  useDictionaryBuild,
  useDictionaryStatus,
  useDictionaryVersion,
} from './dictionary-store';
import { lessonAnchor } from '../lessons/anchors';

const PAGE = 200;
const language = DICTIONARY_LANGUAGE;

export function DictionarySection({ gameId }: { gameId: GameId }) {
  const { t } = useLocale();
  const status = useDictionaryStatus(gameId, language);
  const version = useDictionaryVersion();
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ items: DictionaryEntry[]; total: number } | null>(null);
  /** Форма: `null` — закрыта, `'new'` — новый термин, иначе ключ изменяемой строки (`rowKey`). */
  const [editing, setEditing] = useState<string | null>(null);

  // Состояние словаря — при открытии раздела и когда в интеграции что-то поменялось (указали
  // папку игры, поставили Divine): «собрать нельзя» сменится на «собрать».
  const integration = useIntegration(gameId).status;
  const gameReady = integration === null ? null : integration.gamePath?.valid === true;
  const canOpen = integration?.canOpen ?? null;
  useEffect(() => {
    void refreshDictionary(gameId, language).catch((error: unknown) => toastError(error, t));
  }, [gameId, gameReady, canOpen]); // eslint-disable-line react-hooks/exhaustive-deps -- t не меняет запрос

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      call('dictionary:search', { gameId, language, query, limit: PAGE })
        .then((found) => {
          if (alive) setResult(found);
        })
        .catch((error: unknown) => toastError(error, t));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [gameId, query, version]); // eslint-disable-line react-hooks/exhaustive-deps -- t не меняет запрос

  return (
    <div className="space-y-6">
      <OfficialPlate gameId={gameId} status={status} />

      <div className="flex flex-wrap items-center gap-3">
        <label
          className="mat-field flex h-10 min-w-[260px] flex-1 items-center gap-2.5 px-3.5"
          {...lessonAnchor('dictionary.search')}
        >
          <Search {...ICON_SM} className="flex-none text-fg-3" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.dictionary.search}
            className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-fg-4"
          />
        </label>
        <Button
          variant="tinted"
          tone="game"
          icon={<Plus {...ICON_SM} />}
          {...lessonAnchor('dictionary.add')}
          onClick={() => setEditing('new')}
          disabled={editing === 'new'}
        >
          {t.dictionary.add}
        </Button>
        {/* Поделиться словарём и взять чужой: у кого нет игры, словарь берут так. */}
        <span className="flex gap-1.5" {...lessonAnchor('dictionary.share')}>
          <Button
            variant="secondary"
            icon={<FileDown {...ICON_SM} />}
            title={t.dictionary.importHint}
            onClick={() => void runImport(gameId, t)}
          >
            {t.dictionary.import}
          </Button>
          <Button
            variant="secondary"
            icon={<FileUp {...ICON_SM} />}
            title={t.dictionary.exportHint}
            disabled={status === null || (status.user === 0 && status.official.names === 0)}
            onClick={() => void runExport(gameId, t)}
          >
            {t.dictionary.export}
          </Button>
        </span>
      </div>
      <p className="-mt-3 text-caption text-fg-3">{t.dictionary.hint}</p>

      {editing === 'new' && (
        <TermForm
          initial={{ source: query.trim(), target: '', note: '' }}
          onCancel={() => setEditing(null)}
          onSave={async (term) => {
            await saveTerm(gameId, language, term);
            toast({ tone: 'success', title: t.dictionary.saved });
            setEditing(null);
          }}
        />
      )}

      {result === null ? (
        <div className="grid h-24 place-items-center">
          <Spinner size={20} className="text-fg-3" />
        </div>
      ) : result.items.length === 0 ? (
        <EmptyState
          quiet
          icon={<BookOpenText size={24} strokeWidth={1.5} />}
          title={t.dictionary.empty}
          text={status?.official.names === 0 ? t.dictionary.emptyText : undefined}
          className="pt-10"
        />
      ) : (
        <ul className="space-y-2" {...lessonAnchor('dictionary.terms')}>
          {result.items.map((item) =>
            editing === rowKey(item) ? (
              <li key={rowKey(item)}>
                <TermForm
                  initial={{ source: item.source, target: item.target, note: item.note }}
                  onCancel={() => setEditing(null)}
                  onSave={async (term) => {
                    // Официальное имя не меняется в файлах игры: правка становится своим
                    // термином, а он главнее официального.
                    const id = item.origin === 'user' ? item.id : null;
                    await saveTerm(gameId, language, id === null ? term : { ...term, id });
                    toast({
                      tone: 'success',
                      title: id === null ? t.dictionary.savedOwn : t.dictionary.saved,
                    });
                    setEditing(null);
                  }}
                />
              </li>
            ) : (
              <TermRow
                key={rowKey(item)}
                item={item}
                onEdit={() => setEditing(rowKey(item))}
                onRemove={async () => {
                  if (item.id === null) return;
                  await removeTerm(gameId, language, item.id);
                  toast({ tone: 'info', title: t.dictionary.removed });
                }}
              />
            ),
          )}
        </ul>
      )}
      {result !== null && result.total > result.items.length && (
        <p className="text-center text-label text-fg-3">
          {t.dictionary.shown(result.items.length, result.total)}
        </p>
      )}
    </div>
  );
}

/** Ключ строки списка: свой термин — по id, официальный — по английскому. */
const rowKey = (item: DictionaryEntry): string =>
  item.origin === 'user' && item.id !== null ? `user:${item.id}` : `official:${item.source}`;

/** Импорт словаря из файла: итог — тостом; закрытый диалог — тишина. */
async function runImport(gameId: GameId, t: Messages): Promise<void> {
  const dict = t.dictionary;
  try {
    const result = await importDictionary(gameId, language);
    const parts = [
      dict.importAdded(result.added),
      ...(result.kept > 0 ? [dict.importKept(result.kept)] : []),
      ...(result.names > 0 ? [dict.importNames(result.names)] : []),
      ...(result.officialSkipped ? [dict.importOfficialSkipped] : []),
    ];
    toast({ tone: 'success', title: dict.imported, message: ` · ${parts.join(', ')}` });
  } catch (error) {
    if (isErrorCode(error, 'ABORTED')) return;
    const reason = error instanceof IpcError ? error.details?.reason : undefined;
    if (reason === 'bad-file' || reason === 'other-game' || reason === 'other-language') {
      toast({ tone: 'warning', title: dict.importFailed, message: dict.importReasons[reason] });
      return;
    }
    toastError(error, t);
  }
}

async function runExport(gameId: GameId, t: Messages): Promise<void> {
  const dict = t.dictionary;
  try {
    const result = await exportDictionary(gameId, language);
    toast({
      tone: 'success',
      title: dict.exported,
      message: ` · ${result.path}`,
    });
  } catch (error) {
    if (!isErrorCode(error, 'ABORTED')) toastError(error, t);
  }
}

/** Официальный словарь: откуда, сколько, когда собран; собрать или собрать заново. */
function OfficialPlate({ gameId, status }: { gameId: GameId; status: DictionaryStatus | null }) {
  const { t, language: ui } = useLocale();
  const dict = t.dictionary;
  const building = useDictionaryBuild(gameId, language);
  const official = status?.official ?? null;
  const build = () =>
    void buildDictionary(gameId, language)
      .then((next) => toast({ tone: 'success', title: dict.built(next.official.names) }))
      .catch((error: unknown) => toastError(error, t));

  let hint: string;
  if (official === null) hint = dict.checking;
  else if (status?.supported === false) hint = dict.officialNone;
  else if (building !== null) hint = dict.officialBuilding;
  else if (official.imported && official.builtAt !== null) {
    hint = dict.officialImported(official.names, formatDateTime(official.builtAt, ui));
  } else if (official.state === 'ready' && official.builtAt !== null) {
    hint = dict.officialReady(
      official.names,
      official.tags,
      official.texts,
      formatDateTime(official.builtAt, ui),
    );
  } else if (official.state === 'outdated') hint = dict.officialOutdated;
  else if (official.reason === 'no-game') hint = dict.officialNoGame;
  else if (official.reason === 'no-tool') hint = dict.officialNoTool;
  else hint = dict.officialMissing;

  const canBuild = official !== null && official.reason === null && status?.supported !== false;
  // Собрать нельзя и словаря нет: можно взять чужой.
  const offerImport =
    official !== null &&
    status?.supported !== false &&
    official.reason !== null &&
    !official.imported;
  return (
    <section className="mat-plate rounded-plate px-5 py-4" {...lessonAnchor('dictionary.official')}>
      <div className="flex flex-wrap items-center gap-4">
        <span className="squircle mat-raised size-10 text-fg-2">
          <BookOpenText {...ICON} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-fg">
            {dict.official}
            <span className="text-caption font-normal text-fg-3">{dict.languages}</span>
            {official?.state === 'ready' && (
              <Badge tone="success">
                {official.imported ? dict.stateImported : dict.stateReady}
              </Badge>
            )}
            {official?.state === 'outdated' && <Badge tone="warning">{dict.stateOutdated}</Badge>}
          </p>
          <p
            className={cx(
              'text-label',
              official?.state === 'outdated' || (official?.reason != null && !official.imported)
                ? 'text-warning'
                : 'text-fg-3',
            )}
          >
            {hint}
          </p>
        </div>
        {official === null ? (
          <Spinner size={16} />
        ) : status?.supported === false ? null : official.reason !== null ? (
          // Сразу то, что нужно сделать: панель откроется на этом месте и подсветит его.
          <Button
            variant={official.imported ? 'secondary' : 'tinted'}
            tone={official.imported ? 'neutral' : 'game'}
            icon={
              official.reason === 'no-game' ? <FolderOpen {...ICON_SM} /> : <Wrench {...ICON_SM} />
            }
            onClick={() =>
              requestIntegrationPanel(official.reason === 'no-game' ? 'path' : 'tools')
            }
          >
            {official.reason === 'no-game' ? dict.setGamePath : dict.installTools}
          </Button>
        ) : (
          <Button
            variant={official.state === 'ready' ? 'secondary' : 'tinted'}
            tone={official.state === 'ready' ? 'neutral' : 'game'}
            icon={<RefreshCw {...ICON_SM} />}
            loading={building !== null}
            disabled={!canBuild}
            onClick={build}
          >
            {official.imported
              ? dict.buildOwn
              : official.state === 'missing'
                ? dict.build
                : dict.rebuild}
          </Button>
        )}
      </div>
      {building !== null && (
        <ProgressBar
          className="mt-3"
          tone="game"
          value={building.total > 0 ? building.done / building.total : null}
          label={dict.officialBuilding}
        />
      )}
      {offerImport && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line-subtle pt-3">
          <p className="min-w-0 flex-1 text-label text-fg-2">{dict.noGameImport}</p>
          <Button
            size="sm"
            variant="secondary"
            icon={<FileDown {...ICON_SM} />}
            onClick={() => void runImport(gameId, t)}
          >
            {dict.importShared}
          </Button>
        </div>
      )}
      {status?.supported !== false && (
        <p className="mt-2 text-caption text-fg-4">{dict.readOnly}</p>
      )}
    </section>
  );
}

function TermRow(props: {
  item: DictionaryEntry;
  onEdit: () => void;
  onRemove: () => Promise<void>;
}) {
  const { t } = useLocale();
  const dict = t.dictionary;
  const { item } = props;
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return undefined;
    const timer = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(timer);
  }, [confirm]);
  const details =
    item.origin === 'user'
      ? [item.replaces === null ? null : dict.replaces(item.replaces), item.note || null]
      : item.kinds.map((kind) => dict.kinds[kind]);
  const editLabel = item.origin === 'user' ? dict.edit : dict.editOfficial;
  return (
    <li className="dict-row mat-plate rounded-plate" data-origin={item.origin}>
      {/* Вся строка — кнопка «изменить»: официальную правку ULTIMA сохранит своим термином. */}
      <button type="button" className="dict-row-main" title={editLabel} onClick={props.onEdit}>
        <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="text-body text-fg-2">{item.source}</span>
          <span className="text-fg-4" aria-hidden>
            →
          </span>
          <span className="text-body font-semibold text-fg">{item.target}</span>
          {item.origin === 'user' && <Badge tone="ai">{dict.yours}</Badge>}
        </span>
        {details.some((detail) => detail !== null) && (
          <span className="mt-0.5 block truncate text-caption text-fg-3">
            {details.filter((detail) => detail !== null).join(' · ')}
          </span>
        )}
      </button>
      <span className="flex flex-none items-center gap-1">
        <IconButton
          size="sm"
          className="dict-row-edit"
          label={editLabel}
          icon={<Pencil {...ICON_SM} />}
          onClick={props.onEdit}
        />
      </span>
      {item.origin === 'user' && (
        <span className="flex flex-none items-center gap-1">
          <IconButton
            size="sm"
            tone={confirm ? 'danger' : 'neutral'}
            label={confirm ? dict.removeConfirm : dict.remove}
            icon={<Trash2 {...ICON_SM} />}
            onClick={() => {
              if (!confirm) {
                setConfirm(true);
                return;
              }
              setConfirm(false);
              void props.onRemove().catch((error: unknown) => toastError(error, t));
            }}
          />
        </span>
      )}
    </li>
  );
}

/** Свой термин: английский, перевод, заметка. Enter сохраняет, Esc — отмена. */
export function TermForm(props: {
  initial: { source: string; target: string; note: string };
  onSave: (term: { source: string; target: string; note: string }) => Promise<void>;
  onCancel: () => void;
  compact?: boolean;
}) {
  const { t } = useLocale();
  const dict = t.dictionary;
  const [source, setSource] = useState(props.initial.source);
  const [target, setTarget] = useState(props.initial.target);
  const [note, setNote] = useState(props.initial.note);
  const [saving, setSaving] = useState(false);
  const sourceRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    (props.initial.source === '' ? sourceRef : targetRef).current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- фокус при открытии формы

  const valid = source.trim() !== '' && target.trim() !== '' && !/[<>]/.test(source + target);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    props
      .onSave({ source: source.trim(), target: target.trim(), note: note.trim() })
      .catch((error: unknown) => toastError(error, t))
      .finally(() => setSaving(false));
  };
  const field = 'mat-field h-10 w-full px-3 text-body outline-none placeholder:text-fg-4';
  return (
    <form
      className={cx(
        'dict-form mat-plate rounded-plate',
        props.compact === true && 'dict-form-compact',
      )}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          props.onCancel();
        }
      }}
    >
      <input
        ref={sourceRef}
        name="source"
        value={source}
        maxLength={200}
        onChange={(event) => setSource(event.target.value)}
        placeholder={dict.source}
        aria-label={dict.source}
        className={field}
      />
      <input
        ref={targetRef}
        name="target"
        value={target}
        maxLength={200}
        onChange={(event) => setTarget(event.target.value)}
        placeholder={dict.target}
        aria-label={dict.target}
        className={field}
      />
      {props.compact !== true && (
        <input
          name="note"
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          placeholder={dict.note}
          aria-label={dict.note}
          className={cx(field, 'dict-form-note')}
        />
      )}
      <span className="dict-form-actions">
        <Button
          type="submit"
          variant="tinted"
          tone="success"
          icon={<Check {...ICON_SM} />}
          loading={saving}
          disabled={!valid}
        >
          {dict.save}
        </Button>
        <IconButton label={dict.cancel} icon={<X {...ICON_SM} />} onClick={props.onCancel} />
      </span>
    </form>
  );
}
