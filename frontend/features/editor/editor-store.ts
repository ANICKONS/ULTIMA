// Стор редактора вне React (идея v2, счётчики доработаны). Ввод символа меняет одну строку:
// подписчик строки узнаёт об этом сразу (поле ввода управляемое), сводка — раз в кадр, а
// счётчики двигаются на ±1 без прохода по всем строкам. «Не сохранено» — сравнение с последним
// сохранением (как в 1.x): ввели слово и стёрли — правок нет. Сохраняется состояние на момент
// сериализации, поэтому правки, сделанные во время сохранения, остаются несохранёнными.
import { withLanguageSuffix } from '@shared/languages';
import {
  isTechnical,
  type Project,
  type ProjectChanges,
  type ProjectMeta,
  type SourceStringKind,
} from '@shared/projects';
import type { TranslationFailure } from '@shared/translation';
import { findIssues, type IssueCode } from './markup';

export type EditorFilter = 'all' | 'untranslated' | 'bookmarked' | 'machine' | 'hidden';

/** Своя строка (MSC): текст, которого нет в моде, и его перевод. */
export type CustomString = Readonly<Project['custom'][number]>;

export interface RowState {
  readonly key: string;
  /** Номер строки в исходнике, с 1. */
  readonly number: number;
  readonly original: string;
  readonly text: string;
  readonly translated: boolean;
  readonly bookmarked: boolean;
  /** Строка в «Скрытых»: скрыта вручную или техническая. */
  readonly hidden: boolean;
  /** Техническая (оценка классификатора или ручная пометка): в сборку не идёт. */
  readonly technical: boolean;
  /** Классификатор не уверен, что это текст, и человек ещё не решил. */
  readonly uncertain: boolean;
  /** Перевод вставил авто-перевод, человек его ещё не правил и не отметил проверенным. */
  readonly machine: boolean;
  readonly issues: readonly IssueCode[];
  /** Авто-перевод не справился со строкой в этом сеансе: она пустая и стоит в «Проверке». */
  readonly failure: TranslationFailure | null;
  /**
   * Перевод в строку только что принёс авто-перевод: номер вспышки (ключ для анимации).
   * Держится, пока идёт вспышка (FLASH_MS), потом снова 
ull: при возврате строки
   * прокруткой вспышка не повторяется.
   */
  readonly flash: number | null;
}

export interface EditorCounts {
  /** Строк в фильтре «Все» (без скрытых и технических). */
  readonly all: number;
  readonly untranslated: number;
  readonly bookmarked: number;
  /** Видимых строк с непроверенным машинным переводом. */
  readonly machine: number;
  /** Скрытых и технических строк. */
  readonly hidden: number;
  /** Строк с замечаниями к разметке (их проверяет и сборка). */
  readonly issues: number;
  /** Строк, которые авто-перевод не смог перевести. */
  readonly failed: number;
}

export interface EditorSummary {
  readonly dirty: boolean;
  readonly filter: EditorFilter;
  readonly language: string;
  /**
   * Строк в исходнике и сколько из них переведено — как в карточке проекта и в сборке.
   * У игры с классификатором (MSC) скрытые и технические строки не считаются: в сборку они
   * не идут.
   */
  readonly total: number;
  readonly translated: number;
  readonly counts: EditorCounts;
  /** Меняется, когда меняется состав строк фильтра. */
  readonly structure: number;
  /** Меняется, когда меняется список замечаний. */
  readonly issuesVersion: number;
}

export interface EditorStore {
  getRow(key: string): RowState | undefined;
  subscribeRow(key: string, listener: () => void): () => void;
  /** Ключи строк текущего фильтра в порядке исходника. Не меняется от ввода текста. */
  getScope(): readonly string[];
  /** Ключи строк с замечаниями и непереведённых авто-переводом, в порядке исходника. */
  getIssueKeys(): readonly string[];
  /** Строки для авто-перевода: без перевода, не скрытые, не технические. */
  getUntranslated(): { key: string; text: string }[];
  /**
   * Строки для «Перевести заново»: из `keys` — те, где машинный перевод ещё не проверен
   * и не исправлен.
   */
  getMachineUnits(keys: readonly string[]): { key: string; text: string }[];
  /** Уже переведённые строки (оригинал и перевод): память переводов для авто-перевода. */
  getTranslated(): { text: string; translation: string; machine: boolean }[];
  /**
   * Переводы авто-перевода. Строка, которую человек успел заполнить, не трогается: правка
   * человека побеждает. `replace` — «Перевести заново»: заменяется и прежний машинный
   * перевод, если человек его ещё не проверил и не исправил. Возвращает, сколько строк
   * заполнено.
   */
  applyMachine(
    units: readonly { key: string; text: string }[],
    options?: { replace?: boolean },
  ): number;
  /** Строки, которые авто-перевод не смог перевести (только ещё пустые). */
  setFailed(units: readonly { key: string; reason: TranslationFailure }[]): void;
  /** Новая задача авто-перевода: прежние неудачи забываются. */
  clearFailed(): void;
  setText(key: string, text: string): void;
  /** Очистить перевод строк; возвращает, сколько было очищено. */
  clearMany(keys: readonly string[]): number;
  /** Строки для файла обмена: перевод, а где его нет — оригинал. */
  exportStrings(): { key: string; text: string }[];
  /**
   * Применить строки из файла обмена. Берутся только строки этого мода с непустым текстом,
   * который отличается от оригинала: оригинал в файле — это «ещё не переведено».
   */
  applyImported(strings: readonly { key: string; text: string }[]): ImportResult;
  toggleBookmark(key: string): void;
  /**
   * Машинный перевод проверен: пометка снимается, текст остаётся, а строка сразу уходит из
   * фильтра «Машинный».
   */
  acceptMachine(keys: readonly string[]): number;
  /**
   * Вернуть строки в авто-перевод (отменить «Оставить все»): пометка возвращается строкам с
   * текстом, и в фильтре «Авто-перевод» они снова видны.
   */
  restoreMachine(keys: readonly string[]): number;
  /** Скрыть строку или вернуть её (у технической — пометкой «текст»). */
  toggleHidden(key: string): void;
  setFilter(filter: EditorFilter): void;
  getMeta(): ProjectMeta;
  setMeta(patch: Partial<ProjectMeta>): void;
  subscribeMeta(listener: () => void): () => void;
  /** Свои строки. Любая правка даёт новый список: подписчик сравнивает по ссылке. */
  getCustom(): readonly CustomString[];
  subscribeCustom(listener: () => void): () => void;
  /** Пустая своя строка в конце списка; возвращает её id. */
  addCustom(): string;
  updateCustom(id: string, patch: Partial<Pick<CustomString, 'source' | 'target'>>): void;
  removeCustom(id: string): void;
  setLanguage(code: string): void;
  getSummary(): EditorSummary;
  subscribe(listener: () => void): () => void;
  /** Правки для `projects:save`: полная замена, без слияния. */
  serialize(): ProjectChanges;
  getRevision(): number;
  isDirty(): boolean;
  /** Сохранена ревизия `revision` (та, что была при сериализации). */
  markSaved(revision: number): void;
}

export interface ImportResult {
  /** Строк, перевод которых изменился. */
  applied: number;
  /** Строк мода, где перевод уже такой же, пустой или равен оригиналу. */
  unchanged: number;
  /** Ключей, которых в этом моде нет. */
  unknown: number;
}

export interface EditorStoreOptions {
  strings: readonly { key: string; text: string; kind?: SourceStringKind | undefined }[];
  project: Project;
  /**
   * У игры есть классификатор строк (MSC): технические строки ведут себя как скрытые. Без
   * него (BG3) оценка и пометки `rows.technical` на видимость не влияют.
   */
  classifier?: boolean;
  /** Сводка обновляется раз в кадр; в тестах — синхронно. */
  schedule?: (run: () => void) => void;
  /** Таймер снятия вспышки; в тестах — ручной. */
  timer?: (run: () => void, ms: number) => void;
}

/** Длительность вспышки строки после авто-перевода (как анимация .row-flash). */
export const FLASH_MS = 900;

const hasText = (text: string): boolean => text.trim() !== '';
const sameMeta = (a: ProjectMeta, b: ProjectMeta): boolean =>
  a.name === b.name &&
  a.author === b.author &&
  a.description === b.description &&
  a.uuid === b.uuid;

/** Состояние на момент сохранения: с ним сравнивается текущее. */
interface SavedState {
  texts: ReadonlyMap<string, string>;
  bookmarked: ReadonlySet<string>;
  machine: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  technical: Readonly<Record<string, boolean>>;
  custom: readonly CustomString[];
  meta: ProjectMeta;
  language: string;
}
const sameIssues = (a: readonly IssueCode[] | undefined, b: readonly IssueCode[]): boolean =>
  (a ?? []).join() === b.join();
const sameCustom = (a: readonly CustomString[], b: readonly CustomString[]): boolean =>
  a.length === b.length &&
  a.every((item, at) => {
    const other = b[at];
    return (
      other !== undefined &&
      other.id === item.id &&
      other.source === item.source &&
      other.target === item.target
    );
  });

interface Row {
  key: string;
  original: string;
  kind: SourceStringKind | undefined;
}

export function createEditorStore(options: EditorStoreOptions): EditorStore {
  const schedule = options.schedule ?? ((run) => requestAnimationFrame(run));
  const timer = options.timer ?? ((run, ms) => void setTimeout(run, ms));
  const { project } = options;
  const classifier = options.classifier === true;

  const rows: Row[] = [];
  const index = new Map<string, number>();
  for (const item of options.strings) {
    // Повтор ключа в моде — одна строка: ключ — идентичность строки в таблице.
    if (index.has(item.key)) continue;
    index.set(item.key, rows.length);
    rows.push({ key: item.key, original: item.text, kind: item.kind });
  }
  const rowOf = (key: string): Row | undefined => {
    const at = index.get(key);
    return at === undefined ? undefined : rows[at];
  };

  const texts = new Map<string, string>();
  /** Переводы строк, которых в этой версии мода нет: сохраняются как есть. */
  const stale: Record<string, string> = {};
  for (const [key, text] of Object.entries(project.translations)) {
    if (text === '') continue;
    if (index.has(key)) texts.set(key, text);
    else stale[key] = text;
  }
  const known = (keys: readonly string[]) => keys.filter((key) => index.has(key));
  const unknown = (keys: readonly string[]) => keys.filter((key) => !index.has(key));
  const bookmarked = new Set(known(project.rows.bookmarked));
  const hidden = new Set(known(project.rows.hidden));
  const staleBookmarked = unknown(project.rows.bookmarked);
  const staleHidden = unknown(project.rows.hidden);
  // Пометка имеет смысл только у строки с переводом.
  const machine = new Set(known(project.rows.machine).filter((key) => texts.has(key)));
  const staleMachine = unknown(project.rows.machine);
  /** Ручные пометки «техническая / текст» поверх классификатора, и для ключей вне мода. */
  const technical: Record<string, boolean> = { ...project.rows.technical };
  let custom: readonly CustomString[] = project.custom.map((item) => Object.freeze({ ...item }));
  let meta: ProjectMeta = { ...project.meta };
  let language = project.target.language;

  const technicalRow = (row: Row): boolean => classifier && isTechnical(row, technical);
  /** Строка вне рабочих фильтров: скрыта вручную или техническая. */
  const outRow = (row: Row): boolean => hidden.has(row.key) || technicalRow(row);
  /** Строка в прогрессе: у игр с классификатором — только та, что идёт в сборку. */
  const countedRow = (row: Row): boolean => !classifier || !outRow(row);

  const issues = new Map<string, readonly IssueCode[]>();
  const failures = new Map<string, TranslationFailure>();
  const flashes = new Map<string, number>();
  let flashSeq = 0;
  let total = 0;
  let translated = 0;
  let outCount = 0;
  let untranslatedVisible = 0;
  let bookmarkedVisible = 0;
  let machineVisible = 0;
  for (const row of rows) {
    const text = texts.get(row.key) ?? '';
    const done = hasText(text);
    if (countedRow(row)) {
      total += 1;
      if (done) translated += 1;
    }
    if (outRow(row)) {
      outCount += 1;
    } else {
      if (!done) untranslatedVisible += 1;
      if (bookmarked.has(row.key)) bookmarkedVisible += 1;
      if (machine.has(row.key)) machineVisible += 1;
    }
    if (done) {
      const found = findIssues(row.original, text);
      if (found.length > 0) issues.set(row.key, found);
    }
  }

  const capture = (): SavedState => ({
    texts: new Map(texts),
    bookmarked: new Set(bookmarked),
    machine: new Set(machine),
    hidden: new Set(hidden),
    technical: { ...technical },
    // Список и его элементы не меняются на месте: копия не нужна.
    custom,
    meta: { ...meta },
    language,
  });
  let saved = capture();
  /** Ключи, у которых перевод или пометки отличаются от сохранённых. */
  const changedTexts = new Set<string>();
  const changedRows = new Set<string>();
  /** Снимки сериализованных ревизий: markSaved берёт тот, что ушёл на диск. */
  const snapshots = new Map<number, SavedState>();

  const trackText = (key: string): void => {
    if ((texts.get(key) ?? '') === (saved.texts.get(key) ?? '')) changedTexts.delete(key);
    else changedTexts.add(key);
  };
  const trackRow = (key: string): void => {
    const same =
      bookmarked.has(key) === saved.bookmarked.has(key) &&
      machine.has(key) === saved.machine.has(key) &&
      hidden.has(key) === saved.hidden.has(key) &&
      technical[key] === saved.technical[key];
    if (same) changedRows.delete(key);
    else changedRows.add(key);
  };
  const dirtyNow = (): boolean =>
    changedTexts.size > 0 ||
    changedRows.size > 0 ||
    language !== saved.language ||
    !sameMeta(meta, saved.meta) ||
    !sameCustom(custom, saved.custom);

  let filter: EditorFilter = 'all';
  /** «Без перевода» — снимок на момент выбора: переведённая строка не исчезает из-под курсора. */
  let untranslatedSnapshot: Set<string> | null = null;
  /**
   * «Машинный» — тоже снимок: исправленная строка не исчезает из-под курсора. Проверенную
   * (`acceptMachine`) снимок отпускает сразу: в фильтре остаётся то, что ещё не проверено.
   */
  let machineSnapshot: Set<string> | null = null;
  let structure = 0;
  let issuesVersion = 0;
  let revision = 0;

  const rowListeners = new Map<string, Set<() => void>>();
  const rowStates = new Map<string, RowState>();
  const metaListeners = new Set<() => void>();
  const customListeners = new Set<() => void>();
  const summaryListeners = new Set<() => void>();
  let summary: EditorSummary | null = null;
  let scheduled = false;

  function buildSummary(): EditorSummary {
    return {
      dirty: dirtyNow(),
      filter,
      language,
      total,
      translated,
      counts: {
        all: rows.length - outCount,
        untranslated: untranslatedVisible,
        bookmarked: bookmarkedVisible,
        machine: machineVisible,
        hidden: outCount,
        issues: issues.size,
        failed: failures.size,
      },
      structure,
      issuesVersion,
    };
  }

  function flush(): void {
    scheduled = false;
    summary = buildSummary();
    for (const listener of summaryListeners) listener();
  }

  function summaryChanged(): void {
    if (scheduled) return;
    scheduled = true;
    schedule(flush);
  }

  function changed(): void {
    revision += 1;
    summaryChanged();
  }

  function rowChanged(key: string): void {
    rowStates.delete(key);
    const listeners = rowListeners.get(key);
    if (listeners !== undefined) for (const listener of listeners) listener();
  }

  function metaChanged(): void {
    for (const listener of metaListeners) listener();
    changed();
  }

  function setCustom(next: readonly CustomString[]): void {
    custom = next;
    for (const listener of customListeners) listener();
    changed();
  }

  let scopeCache: { structure: number; keys: readonly string[] } | null = null;
  let issueCache: { version: number; keys: readonly string[] } | null = null;

  function inScope(row: Row): boolean {
    const { key } = row;
    const isOut = outRow(row);
    switch (filter) {
      case 'all':
        return !isOut;
      case 'untranslated':
        return !isOut && untranslatedSnapshot?.has(key) === true;
      case 'bookmarked':
        return !isOut && bookmarked.has(key);
      case 'machine':
        return !isOut && machineSnapshot?.has(key) === true;
      case 'hidden':
        return isOut;
    }
  }

  /**
   * Ручная пометка «техническая» (`true`) или «текст» (`false`). Если строка возвращается к
   * сохранённому состоянию, возвращается и сохранённая запись: «скрыть и вернуть» не оставляет
   * правок, как и с остальными полями.
   */
  function setOverride(row: Row, value: boolean): void {
    const before = saved.technical[row.key];
    if (isTechnical(row, saved.technical) !== value) technical[row.key] = value;
    else if (before === undefined) delete technical[row.key];
    else technical[row.key] = before;
  }

  /** Изменить видимость строки: счётчики фильтров и прогресса сдвигаются на ±1. */
  function changeOut(row: Row, mutate: () => void): void {
    const before = outRow(row);
    mutate();
    const after = outRow(row);
    if (before !== after) {
      const sign = after ? -1 : 1;
      const done = hasText(texts.get(row.key) ?? '');
      outCount -= sign;
      if (!done) untranslatedVisible += sign;
      if (bookmarked.has(row.key)) bookmarkedVisible += sign;
      if (machine.has(row.key)) machineVisible += sign;
      if (classifier) {
        total += sign;
        if (done) translated += sign;
      }
      structure += 1;
    }
    trackRow(row.key);
    rowChanged(row.key);
    changed();
  }

  function updateIssues(key: string, original: string, text: string): void {
    const next = findIssues(original, text);
    const previous = issues.get(key);
    if (sameIssues(previous, next)) return;
    if (next.length > 0) issues.set(key, next);
    else issues.delete(key);
    issuesVersion += 1;
  }

  /** Записать перевод строки. `fromMachine` — его вставил авто-перевод (пометка ставится). */
  function writeText(key: string, text: string, fromMachine: boolean): void {
    const row = rowOf(key);
    if (row === undefined) return;
    const previous = texts.get(key) ?? '';
    if (previous === text) return;
    if (text === '') texts.delete(key);
    else texts.set(key, text);
    const was = hasText(previous);
    const now = hasText(text);
    if (was !== now) {
      if (countedRow(row)) translated += now ? 1 : -1;
      if (!outRow(row)) untranslatedVisible += now ? -1 : 1;
    }
    updateIssues(key, row.original, text);
    if (now && failures.delete(key)) issuesVersion += 1;
    const marked = fromMachine && hasText(text);
    if (setMachine(row, marked)) trackRow(key);
    trackText(key);
    rowChanged(key);
    changed();
  }

  /** Поставить или снять пометку; `true` — изменилась. */
  function setMachine(row: Row, on: boolean): boolean {
    if (machine.has(row.key) === on) return false;
    if (on) machine.add(row.key);
    else machine.delete(row.key);
    if (!outRow(row)) machineVisible += on ? 1 : -1;
    return true;
  }

  const store: EditorStore = {
    getRow(key) {
      const cached = rowStates.get(key);
      if (cached !== undefined) return cached;
      const at = index.get(key);
      const row = at === undefined ? undefined : rows[at];
      if (at === undefined || row === undefined) return undefined;
      const text = texts.get(key) ?? '';
      const isTechnicalRow = technicalRow(row);
      const state: RowState = Object.freeze({
        key,
        number: at + 1,
        original: row.original,
        text,
        translated: hasText(text),
        bookmarked: bookmarked.has(key),
        hidden: hidden.has(key) || isTechnicalRow,
        technical: isTechnicalRow,
        uncertain:
          classifier &&
          row.kind === 'uncertain' &&
          technical[key] === undefined &&
          !hidden.has(key),
        machine: machine.has(key),
        issues: issues.get(key) ?? [],
        failure: failures.get(key) ?? null,
        flash: flashes.get(key) ?? null,
      });
      rowStates.set(key, state);
      return state;
    },

    subscribeRow(key, listener) {
      let listeners = rowListeners.get(key);
      if (listeners === undefined) {
        listeners = new Set();
        rowListeners.set(key, listeners);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) rowListeners.delete(key);
      };
    },

    getScope() {
      if (scopeCache?.structure === structure) return scopeCache.keys;
      const keys = rows.filter(inScope).map((row) => row.key);
      scopeCache = { structure, keys };
      return keys;
    },

    getIssueKeys() {
      if (issueCache?.version === issuesVersion) return issueCache.keys;
      const keys = rows
        .filter((row) => issues.has(row.key) || failures.has(row.key))
        .map((row) => row.key);
      issueCache = { version: issuesVersion, keys };
      return keys;
    },

    setText(key, text) {
      writeText(key, text, false);
    },

    acceptMachine(keys) {
      let accepted = 0;
      for (const key of keys) {
        const row = rowOf(key);
        if (row === undefined || !setMachine(row, false)) continue;
        accepted += 1;
        if (machineSnapshot?.delete(key) === true && filter === 'machine') structure += 1;
        trackRow(key);
        rowChanged(key);
      }
      if (accepted > 0) changed();
      return accepted;
    },

    restoreMachine(keys) {
      let restored = 0;
      for (const key of keys) {
        const row = rowOf(key);
        if (row === undefined || !hasText(texts.get(key) ?? '') || !setMachine(row, true)) continue;
        restored += 1;
        // Фильтр «Авто-перевод» держит снимок строк: вернувшиеся снова в нём.
        if (filter === 'machine' && machineSnapshot !== null && !machineSnapshot.has(key)) {
          machineSnapshot.add(key);
          structure += 1;
        }
        trackRow(key);
        rowChanged(key);
      }
      if (restored > 0) changed();
      return restored;
    },

    clearMany(keys) {
      let cleared = 0;
      for (const key of keys) {
        if ((texts.get(key) ?? '') === '') continue;
        store.setText(key, '');
        cleared += 1;
      }
      return cleared;
    },

    getUntranslated() {
      return rows
        .filter(
          (row) =>
            !outRow(row) &&
            // Без классификатора (BG3) пометка строку не скрывает, но авто-перевод её не трогает.
            technical[row.key] !== true &&
            !hasText(texts.get(row.key) ?? '') &&
            hasText(row.original),
        )
        .map((row) => ({ key: row.key, text: row.original }));
    },

    getTranslated() {
      const out: { text: string; translation: string; machine: boolean }[] = [];
      for (const row of rows) {
        const translation = texts.get(row.key) ?? '';
        if (hasText(translation) && hasText(row.original) && translation !== row.original) {
          out.push({ text: row.original, translation, machine: machine.has(row.key) });
        }
      }
      return out;
    },

    getMachineUnits(keys) {
      const units: { key: string; text: string }[] = [];
      for (const key of keys) {
        const row = rowOf(key);
        if (row === undefined || !machine.has(key) || !hasText(row.original)) continue;
        units.push({ key, text: row.original });
      }
      return units;
    },

    applyMachine(units, options = {}) {
      flashSeq += 1;
      const flash = flashSeq;
      const lit: string[] = [];
      for (const unit of units) {
        if (!index.has(unit.key) || !hasText(unit.text)) continue;
        const filled = hasText(texts.get(unit.key) ?? '');
        if (filled && !(options.replace === true && machine.has(unit.key))) continue;
        // До setText: подписчик строки перерисует её уже со вспышкой.
        flashes.set(unit.key, flash);
        writeText(unit.key, unit.text, true);
        lit.push(unit.key);
      }
      if (lit.length > 0) {
        timer(() => {
          for (const key of lit) {
            if (flashes.get(key) !== flash) continue;
            flashes.delete(key);
            rowChanged(key);
          }
        }, FLASH_MS);
      }
      return lit.length;
    },

    setFailed(units) {
      let changedAny = false;
      for (const unit of units) {
        if (!index.has(unit.key) || hasText(texts.get(unit.key) ?? '')) continue;
        if (failures.get(unit.key) === unit.reason) continue;
        failures.set(unit.key, unit.reason);
        rowChanged(unit.key);
        changedAny = true;
      }
      if (changedAny) {
        issuesVersion += 1;
        summaryChanged();
      }
    },

    clearFailed() {
      if (failures.size === 0) return;
      const keys = [...failures.keys()];
      failures.clear();
      for (const key of keys) rowChanged(key);
      issuesVersion += 1;
      summaryChanged();
    },

    exportStrings() {
      return rows.map((row) => {
        const text = texts.get(row.key) ?? '';
        return { key: row.key, text: hasText(text) ? text : row.original };
      });
    },

    applyImported(strings) {
      const result = { applied: 0, unchanged: 0, unknown: 0 };
      for (const item of strings) {
        const at = index.get(item.key);
        const row = at === undefined ? undefined : rows[at];
        if (row === undefined) {
          result.unknown += 1;
        } else if (
          !hasText(item.text) ||
          item.text === row.original ||
          item.text === (texts.get(item.key) ?? '')
        ) {
          result.unchanged += 1;
        } else {
          store.setText(item.key, item.text);
          result.applied += 1;
        }
      }
      return result;
    },

    toggleBookmark(key) {
      const row = rowOf(key);
      if (row === undefined) return;
      const on = !bookmarked.has(key);
      if (on) bookmarked.add(key);
      else bookmarked.delete(key);
      if (!outRow(row)) bookmarkedVisible += on ? 1 : -1;
      if (filter === 'bookmarked') structure += 1;
      trackRow(key);
      rowChanged(key);
      changed();
    },

    toggleHidden(key) {
      const row = rowOf(key);
      if (row === undefined) return;
      changeOut(row, () => {
        if (outRow(row)) {
          hidden.delete(key);
          if (technicalRow(row)) setOverride(row, false);
        } else if (classifier && row.kind !== undefined) {
          // Строку с оценкой классификатора скрывает и возвращает одна пометка «техническая /
          // текст» (как в 1.x), а не список скрытых: решение о ней лежит в одном месте.
          setOverride(row, true);
        } else {
          hidden.add(key);
        }
      });
    },

    setFilter(next) {
      if (next === 'untranslated') {
        untranslatedSnapshot = new Set(
          rows
            .filter((row) => !outRow(row) && !hasText(texts.get(row.key) ?? ''))
            .map((row) => row.key),
        );
      } else {
        untranslatedSnapshot = null;
      }
      machineSnapshot =
        next === 'machine'
          ? new Set(rows.filter((row) => machine.has(row.key)).map((row) => row.key))
          : null;
      if (next === filter && next !== 'untranslated' && next !== 'machine') return;
      filter = next;
      structure += 1;
      summaryChanged();
    },

    getMeta: () => meta,

    setMeta(patch) {
      const next = { ...meta, ...patch };
      if (
        next.name === meta.name &&
        next.author === meta.author &&
        next.description === meta.description &&
        next.uuid === meta.uuid
      ) {
        return;
      }
      meta = next;
      metaChanged();
    },

    subscribeMeta(listener) {
      metaListeners.add(listener);
      return () => {
        metaListeners.delete(listener);
      };
    },

    getCustom: () => custom,

    subscribeCustom(listener) {
      customListeners.add(listener);
      return () => {
        customListeners.delete(listener);
      };
    },

    addCustom() {
      const id = crypto.randomUUID();
      setCustom([...custom, Object.freeze({ id, source: '', target: '' })]);
      return id;
    },

    updateCustom(id, patch) {
      const item = custom.find((entry) => entry.id === id);
      if (item === undefined) return;
      const next = { ...item, ...patch };
      if (next.source === item.source && next.target === item.target) return;
      setCustom(custom.map((entry) => (entry.id === id ? Object.freeze(next) : entry)));
    },

    removeCustom(id) {
      if (!custom.some((entry) => entry.id === id)) return;
      setCustom(custom.filter((entry) => entry.id !== id));
    },

    setLanguage(code) {
      if (code === language) return;
      // Имя с суффиксом прежнего языка («Мод_RU») получает суффикс нового; своё имя не трогаем.
      if (hasText(meta.name) && meta.name === withLanguageSuffix(meta.name, language)) {
        meta = { ...meta, name: withLanguageSuffix(meta.name, code) };
      }
      language = code;
      metaChanged();
    },

    getSummary() {
      summary ??= buildSummary();
      return summary;
    },

    subscribe(listener) {
      summaryListeners.add(listener);
      return () => {
        summaryListeners.delete(listener);
      };
    },

    serialize() {
      snapshots.set(revision, capture());
      const translations: Record<string, string> = { ...stale };
      const bookmarks: string[] = [];
      const hiddenKeys: string[] = [];
      const machineKeys: string[] = [];
      for (const row of rows) {
        const text = texts.get(row.key);
        if (text !== undefined) translations[row.key] = text;
        if (bookmarked.has(row.key)) bookmarks.push(row.key);
        if (hidden.has(row.key)) hiddenKeys.push(row.key);
        if (machine.has(row.key)) machineKeys.push(row.key);
      }
      return {
        target: { language },
        meta: { ...meta },
        translations,
        rows: {
          bookmarked: [...bookmarks, ...staleBookmarked],
          hidden: [...hiddenKeys, ...staleHidden],
          technical: { ...technical },
          machine: [...machineKeys, ...staleMachine],
        },
        // Своя строка без оригинала сохраняется как есть: сборка её пропускает.
        custom: custom.map((item) => ({ ...item })),
      };
    },

    getRevision: () => revision,
    isDirty: dirtyNow,

    markSaved(savedRevision) {
      const snapshot =
        snapshots.get(savedRevision) ?? (savedRevision === revision ? capture() : undefined);
      snapshots.clear();
      if (snapshot === undefined) return;
      saved = snapshot;
      changedTexts.clear();
      changedRows.clear();
      for (const key of new Set([...texts.keys(), ...saved.texts.keys()])) trackText(key);
      const marked = [
        ...bookmarked,
        ...hidden,
        ...machine,
        ...Object.keys(technical),
        ...saved.bookmarked,
        ...saved.hidden,
        ...saved.machine,
        ...Object.keys(saved.technical),
      ];
      for (const key of new Set(marked)) trackRow(key);
      summaryChanged();
    },
  };
  return store;
}
