// Строка таблицы: номер, оригинал с подсветкой разметки, поле перевода и действия.
// Подписана только на свою строку: ввод в одной строке не перерисовывает остальные.
import {
  Check,
  CircleHelp,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  Fragment,
  memo,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Badge } from '../../design/primitives/Controls';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useT } from '../../locales/i18n';
import { setActiveRow } from './active-row';
import { requestRedo } from './auto-translate';
import { replaceFieldText } from './field-text';
import type { EditorStore } from './editor-store';
import { menuRole } from './menu-place';
import { MenuRoleLabel } from './MenuRoleLabel';
import { splitSearch, tokenize } from './markup';

/** Текст с подсветкой разметки и совпадений поиска. Меняет только цвет и фон глифов. */
export const Highlighted = memo(function Highlighted(props: { text: string; query: string }) {
  const tokens = useMemo(() => tokenize(props.text), [props.text]);
  const marks = (value: string): ReactNode =>
    props.query === ''
      ? value
      : splitSearch(value, props.query).map((part, index) =>
          part.match ? (
            <mark key={index} className="tok-mark">
              {part.value}
            </mark>
          ) : (
            <Fragment key={index}>{part.value}</Fragment>
          ),
        );
  return (
    <>
      {tokens.map((token, index) =>
        token.kind === 'text' ? (
          <Fragment key={index}>{marks(token.value)}</Fragment>
        ) : (
          <span key={index} className={`tok-${token.kind}`}>
            {marks(token.value)}
          </span>
        ),
      )}
    </>
  );
});

export interface RowNavigation {
  /** Ctrl+↓ / Ctrl+↑: следующая или предыдущая строка без перевода. */
  next(fromKey: string, direction: 1 | -1): void;
}

export const StringRow = memo(function StringRow(props: {
  store: EditorStore;
  rowKey: string;
  query: string;
  navigation: RowNavigation;
}) {
  const t = useT();
  const { store, rowKey } = props;
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeRow(rowKey, listener),
    [store, rowKey],
  );
  const read = useCallback(() => store.getRow(rowKey), [store, rowKey]);
  const row = useSyncExternalStore(subscribe, read);
  // Имя настройки в подписи строки меню — в переводе, если его уже перевели.
  const menuNames = useSyncExternalStore(store.subscribe, store.getMenuNames);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  if (row === undefined) return null;

  const setText = (text: string) => {
    const field = fieldRef.current;
    if (field === null) store.setText(rowKey, text);
    else replaceFieldText(field, text, () => store.setText(rowKey, text));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && !event.shiftKey && !event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      props.navigation.next(rowKey, 1);
    } else if (ctrl && !event.shiftKey && !event.altKey && event.key === 'ArrowUp') {
      event.preventDefault();
      props.navigation.next(rowKey, -1);
    } else if (ctrl && event.shiftKey && event.code === 'KeyC') {
      event.preventDefault();
      setText(row.original);
    } else if (event.key === 'Escape') {
      event.currentTarget.blur();
    }
  };

  const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();
  const actions = t.editor.rowActions;
  const draft = t.editor.draft;
  const kinds = t.editor.rowKind;

  return (
    <div
      className="editor-row"
      data-translated={row.translated || undefined}
      data-bookmarked={row.bookmarked || undefined}
      data-machine={row.machine || undefined}
      data-issue={row.issues.length > 0 || row.failure !== null || undefined}
    >
      {/* Размытие «Жидкого стекла» — на неподвижном слое: сама строка меняется при наведении. */}
      <span className="editor-frost" aria-hidden />
      {/* Перевод только что принёс авто-перевод — короткая вспышка в цвете ИИ. */}
      {row.flash !== null && <span key={row.flash} className="row-flash" aria-hidden />}
      <div className="row-number">
        {row.bookmarked && (
          <Star size={11} strokeWidth={2.2} fill="currentColor" className="row-star" aria-hidden />
        )}
        <span>{row.number}</span>
        <span className="row-dot" aria-hidden />
      </div>
      <div className="row-original">
        {/* Строка меню настроек: что это за поле — название настройки, подсказка, вариант. */}
        {row.menu !== null && (
          <MenuRoleLabel
            place={row.menu}
            label={menuRole(t.menu, row.menu, menuNames.name(row.menu) ?? row.menu.name)}
            title={menuRole(t.menu, row.menu)}
            translated={row.translated}
          />
        )}
        <Highlighted text={row.original} query={props.query} />
        {/* Оценка классификатора (MSC): техническая строка видна только в «Скрытых». */}
        {row.technical && (
          <Tooltip label={kinds.technicalHint}>
            <span className="ml-2 inline-flex align-middle select-none">
              <Badge>{kinds.technical}</Badge>
            </span>
          </Tooltip>
        )}
        {row.uncertain && (
          <Tooltip label={kinds.uncertainHint}>
            <CircleHelp
              size={13}
              strokeWidth={2}
              className="ml-1.5 inline-block align-[-2px] text-warning select-none"
              aria-label={kinds.uncertainHint}
            />
          </Tooltip>
        )}
      </div>
      <div className="row-translation">
        <div className="string-field">
          <div className="string-field-layer" aria-hidden>
            <Highlighted text={row.text} query={props.query} />
            {/* Последний перенос строки textarea тоже занимает строку. */}
            {'\u200b'}
          </div>
          <textarea
            ref={fieldRef}
            className="string-field-input"
            data-key={rowKey}
            rows={1}
            value={row.text}
            placeholder={t.editor.placeholder}
            aria-label={t.editor.fieldLabel(row.number)}
            onChange={(event) => store.setText(rowKey, event.target.value)}
            onFocus={() => setActiveRow(rowKey)}
            onKeyDown={onKeyDown}
          />
        </div>
        {/* Перевёл ИИ, а человек ещё не решил: оставить как есть, поправить (правка снимает
          метку сама) или перевести эту строку заново. */}
        {row.machine && (
          <div className="row-draft">
            <Sparkles size={12} strokeWidth={2} aria-hidden />
            <span className="row-draft-label">{draft.label}</span>
            <button
              type="button"
              className="row-draft-action"
              title={draft.keepHint}
              onMouseDown={keepFocus}
              onClick={() => store.acceptMachine([rowKey])}
            >
              <Check size={12} strokeWidth={2.2} aria-hidden />
              {draft.keep}
            </button>
            <button
              type="button"
              className="row-draft-action"
              title={draft.redoHint}
              onMouseDown={keepFocus}
              onClick={() => requestRedo([rowKey])}
            >
              <RotateCcw size={12} strokeWidth={2.2} aria-hidden />
              {draft.redo}
            </button>
          </div>
        )}
      </div>
      <div className="row-actions">
        <RowAction
          label={row.bookmarked ? actions.unbookmark : actions.bookmark}
          on={row.bookmarked}
          onMouseDown={keepFocus}
          onClick={() => store.toggleBookmark(rowKey)}
        >
          <Star size={14} strokeWidth={1.9} fill={row.bookmarked ? 'currentColor' : 'none'} />
        </RowAction>
        <RowAction
          label={row.hidden ? actions.unhide : actions.hide}
          onMouseDown={keepFocus}
          onClick={() => store.toggleHidden(rowKey)}
        >
          {row.hidden ? (
            <Eye size={14} strokeWidth={1.9} />
          ) : (
            <EyeOff size={14} strokeWidth={1.9} />
          )}
        </RowAction>
        <RowAction
          label={actions.copyOriginal}
          onMouseDown={keepFocus}
          onClick={() => setText(row.original)}
        >
          <Copy size={14} strokeWidth={1.9} />
        </RowAction>
        <RowAction
          label={actions.clear}
          disabled={row.text === ''}
          onMouseDown={keepFocus}
          onClick={() => setText('')}
        >
          <Eraser size={14} strokeWidth={1.9} />
        </RowAction>
      </div>
    </div>
  );
});

export function RowAction(props: {
  label: string;
  on?: boolean;
  /** Цвет включённого действия: избранное — янтарь, машинный перевод — цвет ИИ. */
  tone?: 'ai';
  disabled?: boolean;
  onMouseDown: (event: { preventDefault(): void }) => void;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="row-action disabled:pointer-events-none disabled:opacity-0"
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.on}
      data-on={props.on === true || undefined}
      data-tone={props.tone}
      disabled={props.disabled}
      onMouseDown={props.onMouseDown}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}
