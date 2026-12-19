// Классификатор строк модов My Summer Car — порт 1.x (`Backend/manager/stringClassifier`).
// Решает, видит ли строку игрок (`text`) или это технический токен (`technical`: ключ, путь,
// имя объекта, формат), чтобы редактор по умолчанию прятал шум, ничего не удаляя. Сомнительное —
// `uncertain`: показывается с пометкой. Перекос осторожный: спрятать настоящую надпись хуже,
// чем показать мусор. Оценка — сумма весов структурных правил (форма строки) и контекста из
// MscLocTool `extract` (в какие API и поля строка уходит в IL), затем по всему моду — проход по
// общим префиксам `Prefix_`. Отличия от 1.x: одиночное слово из одних букв без технического
// контекста не выше `uncertain` (решение владельца, см. `classifyString`); буква нелатинской
// письменности (кириллица и т. п.) — сразу `foreign`; из контекста берутся только `sinks` и
// `fields`, ролей и единственного числа (`sink`, `role`) в `extract` нет.

export type StringCategory = 'text' | 'uncertain' | 'technical';

/** Контекст из MscLocTool `extract` (`context: { sinks?: string[]; fields?: string[] }`). */
export interface StringContext {
  readonly sinks?: readonly string[];
  readonly fields?: readonly string[];
}

export interface ClassifiedString {
  category: StringCategory;
  score: number;
  /** Коды правил, тянувших к «technical» (для подсказки); может быть пустым. */
  reasons: string[];
  /** Не английский (например, уже русский или другая письменность) — `foreign` из 1.x. */
  foreign: boolean;
}

// Списки слов — строкой через пробелы: так их проще читать и сверять с 1.x.
const wordSet = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/));

// ── Исключения: имена мест ───────────────────────────────────────────────────

// Имена мест из игры по форме похожи на шум: одиночное слово с заглавной (→ «technical»),
// диакритика (→ «foreign»). Это всегда текст. Записи — в нормализованном виде.
const CONTENT_EXCEPTIONS = wordSet('peräjärvi loppe rykipohja kesselinperä');

// Нормализация, общая для обоих детекторов: «PERÄJÄRVI.» и «peräjärvi» — одно слово.
const normalizeWord = (word: string): string => word.toLowerCase().replace(/[^\p{L}]/gu, '');
const isContentException = (text: string): boolean => CONTENT_EXCEPTIONS.has(normalizeWord(text));

// ── Структурные правила ──────────────────────────────────────────────────────

const ASSET_EXT =
  /\.(png|jpe?g|tga|dds|bmp|gif|wav|ogg|mp3|aif|unity3d|assetbundle|bundle|prefab|fbx|obj|blend|mat|shader|compute|json|xml|csv|cfg|ini|asset|anim|controller|ttf|otf|lua|cs)$/i;
const GUID = /^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i;
const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;
const VERSION = /^v?\d+(\.\d+){1,3}[a-z0-9]*$/i;

// Разметка Unity (<color=…>, <b>, <size=…>, <quad>) оборачивает только то, что видит игрок.
const RICH_TEXT = /<\/?(?:b|i|color|size|material|quad)\b[^>]*>/i;

// Термины Unity, .NET и PlayMaker целым токеном намекают на код. Спорные слова интерфейса
// (open, close, fold, trigger, button) сюда намеренно не входят.
const TECH_KEYWORDS = wordSet(`
  fsm playmaker mesh collider rigidbody prefab shader
  canvas rect transform gameobject raycast coroutine
  texture material renderer animator spawner hashmap
  enum awake onenable ondisable fixedupdate lateupdate
  vector3 quaternion monobehaviour scriptableobject
`);

// Дни недели и месяцы (по строкам: EN, PT, ES) — текст, а не код: правило «одиночное слово»
// их не трогает. Иностранные всё равно помечает детектор языка.
const CALENDAR = wordSet(`
  monday tuesday wednesday thursday friday saturday sunday
  january february march april may june july august
  september october november december
  segunda terça terca quarta quinta sexta sábado sabado
  domingo janeiro fevereiro março marco abril maio junho
  julho agosto setembro outubro novembro dezembro
  lunes martes miércoles miercoles jueves viernes enero
  febrero marzo mayo junio julio septiembre octubre
  noviembre diciembre
`);

const hasWhitespace = (text: string): boolean => /\s/.test(text);

// `a/b/c` или токен с косой чертой с края (`ITEMS/`, `/Spawn`, `Assets\`) — путь или префикс
// ресурса; в прозе такого нет.
function isPathLike(text: string): boolean {
  if (hasWhitespace(text) || !/[/\\]/.test(text)) return false;
  const segments = text.split(/[/\\]/).filter(Boolean).length;
  return segments >= 2 || /[/\\]$/.test(text) || /^[/\\]/.test(text);
}

// «(Clone)», «(itemx)» или строчный токен от трёх символов в скобках в конце.
const isParenTag = (text: string): boolean =>
  /\((?:clone|itemx)\)/i.test(text) || /\([a-z][a-z0-9]{2,}\)\s*$/.test(text);

// GUID, цвет, версия или строка совсем без букв любой письменности: «{0}», «100%», «-->».
function isFormatOrCode(text: string): boolean {
  const s = text.trim();
  if (s === '') return false;
  if (GUID.test(s) || HEX_COLOR.test(s) || VERSION.test(s)) return true;
  return !/\p{L}/u.test(s);
}

// Длинные ЗАГЛАВНЫЕ (ITEMS, ENABLED) — идентификаторы; короткие (OK, ON, YES) обычно интерфейс
// и только «подозрительны».
function allCapsWeight(text: string): number {
  if (hasWhitespace(text) || !/^[A-Z][A-Z0-9]+$/.test(text)) return 0;
  return text.length >= 5 ? 3 : 1;
}

function keywordWeight(text: string): number {
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return Math.min(tokens.filter((token) => TECH_KEYWORDS.has(token)).length, 2);
}

// «Настоящее слово»: буквы, апостроф или дефис и знак препинания в конце; заглавной может быть
// только первая буква. camelCase, PascalMixed и ЗАГЛАВНЫЕ (DeliveryJobs, djDiff, GFX) не в счёт,
// чтобы «DeliveryJobs Canvas» не сошёл за прозу.
const WORD_LIKE = /^[\p{L}][\p{Ll}'’-]*[.,!?:;]?$/u;

const tokensOf = (text: string): string[] => text.trim().split(/\s+/);

function isMultiword(text: string): boolean {
  const tokens = tokensOf(text);
  return tokens.length >= 2 && tokens.filter((token) => WORD_LIKE.test(token)).length >= 2;
}

// Проза: все токены (от двух) — настоящие слова («Job Details», «Show available delivery jobs»).
// Самый сильный признак текста: вес перекрывает даже технический контекст (+8). Один
// идентификатор среди слов («DeliveryJobs Canvas») прозу ломает.
function isProse(text: string): boolean {
  const tokens = tokensOf(text);
  return tokens.length >= 2 && tokens.every((token) => WORD_LIKE.test(token));
}

// Одиночный токен с буквами — чаще ключ или идентификатор (Start, Button, ID, year), чем текст;
// то же слово в предложении остаётся текстом. Дни, месяцы и имена мест не в счёт.
function isLoneWord(text: string): boolean {
  const s = text.trim();
  if (s.length < 2 || hasWhitespace(s) || !/\p{L}/u.test(s)) return false;
  return !CALENDAR.has(normalizeWord(s)) && !isContentException(s);
}

// Одна буква (R, L, m) — ось, канал или индекс, а не текст.
function isSingleLetter(text: string): boolean {
  const s = text.trim();
  return s.length === 1 && /\p{L}/u.test(s);
}

const isSentenceShaped = (text: string): boolean =>
  /[.!?,:;]\s/.test(text) || /\p{Ll}[.!?]$/u.test(text);

// Пронумерованное имя объекта: короткая фраза из голых токенов с числом в конце (`State 13`,
// `table_pub 6`, `light bulb10`). Не больше трёх токенов и без пунктуации, чтобы предложения
// вроде «Press E to enter» не попадали.
function isWordNumber(text: string): boolean {
  const s = text.trim();
  if (!/\d$/.test(s) || isSentenceShaped(s)) return false;
  const tokens = s.split(/\s+/);
  return tokens.length <= 3 && tokens.every((token) => /^[\p{L}\p{N}_]+$/u.test(token));
}

interface Rule {
  /** Код причины: его подписывает интерфейс. */
  readonly id: string;
  /** Вес больше нуля тянет к «technical», меньше — к «text». */
  readonly score: (text: string) => number;
}

const RULES: readonly Rule[] = [
  { id: 'format', score: (t) => (isFormatOrCode(t) ? 6 : 0) },
  { id: 'path', score: (t) => (isPathLike(t) ? 5 : 0) },
  { id: 'assetExt', score: (t) => (!hasWhitespace(t) && ASSET_EXT.test(t) ? 5 : 0) },
  { id: 'parenTag', score: (t) => (isParenTag(t) ? 4 : 0) },
  // Подчёркивания в прозе не бывает: сильный признак даже рядом с числом (`table_pub 6`).
  { id: 'snake', score: (t) => (/_/.test(t) ? 4 : 0) },
  { id: 'camel', score: (t) => (/[a-z][A-Z]/.test(t) || /[A-Z]{2,}[a-z]/.test(t) ? 3 : 0) },
  { id: 'allCaps', score: allCapsWeight },
  { id: 'alnumMix', score: (t) => (!hasWhitespace(t) && /[A-Za-z]\d|\d[A-Za-z]/.test(t) ? 1 : 0) },
  { id: 'keyword', score: keywordWeight },
  { id: 'singleChar', score: (t) => (isSingleLetter(t) ? 4 : 0) },
  { id: 'wordNumber', score: (t) => (isWordNumber(t) ? 4 : 0) },
  { id: 'loneWord', score: (t) => (isLoneWord(t) ? 2 : 0) },
  { id: 'noSpace', score: (t) => (!hasWhitespace(t) && t.length > 1 ? 1 : 0) },
  { id: 'multiword', score: (t) => (isMultiword(t) ? -4 : 0) },
  { id: 'prose', score: (t) => (isProse(t) ? -8 : 0) },
  // Разметка перебивает всё (и «путь» из «</color>»): оформленная надпись всегда видна.
  { id: 'richText', score: (t) => (RICH_TEXT.test(t) ? -50 : 0) },
  { id: 'sentence', score: (t) => (isSentenceShaped(t) ? -2 : 0) },
  { id: 'hasSpace', score: (t) => (hasWhitespace(t) ? -1 : 0) },
];

// Причины, которые объясняют «technical»; признаки текста в подсказке были бы шумом.
const TECHNICAL_REASONS = wordSet(`
  format path assetExt parenTag snake camel allCaps
  alnumMix keyword singleChar wordNumber loneWord noSpace
  cluster ctxTechnical
`);

const THRESHOLDS = { technical: 3, text: -2 } as const;

// ── Контекст из IL ───────────────────────────────────────────────────────────

// Форма строки не отличает надпись «Open» от ключа «Open» — это видно только по тому, куда
// строка уходит в коде. Веса ±8 намного больше порогов, поэтому контекст решает; если строка и
// показывается, и служит ключом, сигналы гасят друг друга и решает форма.

// Строки, уходящие в эти API, — идентификаторы, ключи и поиск объектов, не интерфейс.
const TECHNICAL_SINKS: readonly RegExp[] = [
  /GameObject::Find/i,
  /GameObject::FindGameObjects?WithTag/i,
  /Transform::Find/i,
  /::GetComponent/i,
  /::SendMessage/i,
  /Resources::Load/i,
  /PlayerPrefs::/i,
  /PlayMaker|HutongGames/i,
  /Animator::(Play|CrossFade|Set(Trigger|Bool|Float|Integer)|Get(Bool|Float|Integer))/i,
  /LayerMask::NameToLayer/i,
  /::set_tag$/i,
  /::set_name$/i,
  /Dictionary`?\d*::|Hashtable::/i,
  /::(ContainsKey|TryGetValue|get_Item|set_Item)/i,
  /Debug::Log/i,
  /Application::LoadLevel|SceneManager::/i,
  /AssetBundle::/i,
  /Type::GetType|Activator::CreateInstance/i,
];

// Эти API показывают строку игроку.
const DISPLAY_SINKS: readonly RegExp[] = [
  /GUI(Layout)?::(Label|Button|Box|Toggle|TextField|TextArea|Window|Tooltip)/i,
  /GUIContent::\.ctor/i,
  /UI\.Text::set_text/i,
  /TMP_?Text::set_text|TextMeshPro\w*::set_text/i,
  /TextMesh::set_text/i,
  /::set_text$/i,
  /Settings::(AddText|AddHeader|Add(CheckBox|Button|Slider|Toggle|TextBox))/i,
  /ModUI::(ShowMessage|CreateMessageBox|ShowYesNoMessage|ShowGuiMessage)/i,
  /Keybind::/i,
];

// Имя поля или свойства сверяется по словам camelCase и snake_case: «stateName», «fsm_state»,
// «TooltipText».
const TECHNICAL_FIELD_WORDS = wordSet(
  'name id tag path key guid fsm layer scene asset prefab state hash index type',
);
const DISPLAY_FIELD_WORDS = wordSet(
  'label title desc description message text caption tooltip hint',
);

function fieldTokens(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((token) => token.toLowerCase());
}

const fieldMatches = (fields: readonly string[], vocabulary: ReadonlySet<string>): boolean =>
  fields.some((field) => fieldTokens(field).some((token) => vocabulary.has(token)));

const anyMatch = (values: readonly string[], patterns: readonly RegExp[]): boolean =>
  values.some((value) => patterns.some((pattern) => pattern.test(value)));

function scoreContext(context: StringContext | undefined): {
  readonly weight: number;
  readonly reasons: readonly string[];
} {
  const sinks = context?.sinks ?? [];
  const fields = context?.fields ?? [];
  const technical = anyMatch(sinks, TECHNICAL_SINKS) || fieldMatches(fields, TECHNICAL_FIELD_WORDS);
  const display = anyMatch(sinks, DISPLAY_SINKS) || fieldMatches(fields, DISPLAY_FIELD_WORDS);
  let weight = 0;
  const reasons: string[] = [];
  if (display) {
    weight -= 8;
    reasons.push('ctxDisplay');
  }
  if (technical) {
    weight += 8;
    reasons.push('ctxTechnical');
  }
  return { weight, reasons };
}

// ── Язык ─────────────────────────────────────────────────────────────────────

// Некоторые авторы кладут в DLL несколько языков (английская строка и её португальский
// двойник). Детектор только помечает строку; прятать ли её, решает пользователь: исходный язык
// другого мода может быть и не английским. Сравнение осторожное: английские слова против
// иностранных слов и романских окончаний.

// Частые английские слова: служебные и лексика игр, интерфейса, машин.
const ENGLISH = wordSet(`
  the and you your yours to of for with from
  this that these those are is was were be been
  will would can could should have has had not all
  each about first into out only also more less off
  on in at by as it its if or but when while
  where what which how why then than there here now
  their his her they them we us my me do does
  press hold click key keys open close opens closed
  use used using save load exit quit start stop
  enable enabled disable disabled button menu settings
  option options please mod game car engine oil fuel
  speed level time day night money cash price pay
  payment discount sleep bed door light lights repair
  part parts buy sell drive gear brake wheel window
  radio phone shop store home house water food beer
  yes no new old show hide add remove reset default
  left right down back next page value amount total
  free full empty low high max min auto mode tank
  visual general random player cloud fuse roadside muscle
`);

// Характерные не английские слова, по блокам: PT (служебные, интерфейс, дни недели), ES,
// PT/ES «de», FR, DE, IT. Подобраны так, чтобы не пересекаться с ENGLISH.
const FOREIGN = wordSet(`
  para com sem nao não voce você na nas nos
  da das dos uma que pela pelo sua seu isso
  aqui agora está esta são sao ao aos pelos pelas
  num numa dele dela

  desconto pagamento dinheiro aleatorio aleatório ligado
  desligado ativado desativado ligar desligar ativar
  desativar sim comprar vender velocidade combustivel
  combustível preço preco opções opcoes configurações
  configuracoes geral adicionar casa banco dobra melhorar
  simular vida novo nova luz liga externa externo
  namoro apartamento garagem expandido jogo porta carro
  noite dia

  sexta terça terca sábado sabado domingo segunda quarta
  quinta

  el la los las con porque pero muy usted también
  tambien cuando desde hasta pago dinero coche guardar

  de

  les une avec sans pour vous dans votre vos oui
  être avez cette argent voiture

  der das und mit ohne nicht sie ein eine ist
  wird oder geld

  senza questo della soldi
`);

// Романские (в основном португальские) окончания на словах подлиннее. Широкие -ar/-er/-ir не
// берутся: они совпадают с английскими (car, her, stir).
const FOREIGN_SUFFIX =
  /(ções|coes|ção|cao|mente|agem|inho|inha|ável|avel|idade|amento|imento|ório|orio|ário|ario|ador|edor|idor|eiro|eira|tura|ado|ada|ido|ida)$/;
const DIACRITICS = /[ãõçáéíóúâêôîûàèìòùñäöüß]/i;

// Не из 1.x: буква нелатинской письменности (кириллица, греческий, …) — точно не английский
// текст; в 1.x русская строка выходила `foreign: false`. Common исключён: там знаки вроде µ.
const NON_LATIN = /(?![\p{Script=Latin}\p{Script=Common}])\p{L}/u;

function detectForeignLanguage(text: string): boolean {
  if (text.trim() === '') return false;
  // Имена мест (Peräjärvi) выбрасываются, чтобы их диакритика не сбивала детектор.
  const words = (text.toLowerCase().match(/[\p{L}]+/gu) ?? []).filter(
    (word) => !isContentException(word),
  );
  if (words.length === 0) return false;
  if (words.some((word) => NON_LATIN.test(word))) return true;

  let english = 0;
  let foreign = 0;
  for (const word of words) {
    // Сначала иностранное: слова из списка (любой длины) и окончания на словах от пяти букв.
    if (FOREIGN.has(word) || (word.length >= 5 && FOREIGN_SUFFIX.test(word))) {
      foreign += 1;
      continue;
    }
    // Английские слова до двух букв не считаются: do, de, na, no, da — это и романские
    // служебные, они ошибочно возвращали иностранную строку в английские.
    if (word.length > 2 && ENGLISH.has(word)) english += 1;
  }
  // Диакритики в английском интерфейсе почти не бывает: строка иностранная, если английских
  // слов в ней меньше половины.
  if (words.some((word) => DIACRITICS.test(word)) && english * 2 < words.length) return true;
  return foreign > english && foreign >= 1;
}

// ── Оценка ───────────────────────────────────────────────────────────────────

// Одиночное слово из одних букв: строчное («yes»), с заглавной («Open», «Saturday») или короткое
// ЗАГЛАВНОЕ («OK», «ID»). Идентификаторы сюда не попадают: внутренние заглавные (GameObject),
// ЗАГЛАВНЫЕ от пяти букв (SATSUMA), подчёркивания, цифры, точки и одна буква.
const PLAIN_WORD = /^(?:\p{Lu}?\p{Ll}+|\p{Lu}{2,4})$/u;

function isPlainWord(text: string): boolean {
  const s = text.trim();
  return s.length >= 2 && PLAIN_WORD.test(s);
}

function categoryOf(score: number): StringCategory {
  if (score >= THRESHOLDS.technical) return 'technical';
  if (score <= THRESHOLDS.text) return 'text';
  return 'uncertain';
}

export function classifyString(text: string, context?: StringContext): ClassifiedString {
  let score = 0;
  const reasons: string[] = [];
  for (const rule of RULES) {
    const weight = rule.score(text);
    if (weight !== 0) {
      score += weight;
      reasons.push(rule.id);
    }
  }
  // Как в 1.x: погасившие друг друга сигналы контекста в причины не попадают.
  const ctx = scoreContext(context);
  if (ctx.weight !== 0) {
    score += ctx.weight;
    reasons.push(...ctx.reasons);
  }
  // Отступление от 1.x (решение владельца). Там «Open», «Start», «OK» набирали 3–4 (loneWord,
  // noSpace, allCaps) и прятались как технические, а это часто подписи кнопок. Пока контекст не
  // тянет к «technical» (нет технического API или поля либо его гасит показ), такое слово не
  // выше «uncertain». Веса правил не меняются, срезается только итоговая оценка.
  if (ctx.weight <= 0 && isPlainWord(text)) {
    score = Math.min(score, THRESHOLDS.technical - 1);
  }
  return {
    category: categoryOf(score),
    score,
    reasons: reasons.filter((reason) => TECHNICAL_REASONS.has(reason)),
    foreign: detectForeignLanguage(text),
  };
}

// `MSCTweaks_fps` → `MSCTweaks`; подчёркивание в начале префиксом не считается.
function prefixOf(text: string): string | null {
  const i = text.indexOf('_');
  return i > 0 ? text.slice(0, i) : null;
}

// Сомнительная строка с префиксом `Prefix_`, под которым в моде уже не меньше двух технических,
// — тоже техническая: так мод называет свои ключи. Считаются только исходные «technical»,
// поднятые этим проходом цепочку не продолжают.
function applyPrefixClustering(
  rows: readonly { readonly text: string; readonly verdict: ClassifiedString }[],
): void {
  const technicalByPrefix = new Map<string, number>();
  for (const { text, verdict } of rows) {
    if (verdict.category !== 'technical') continue;
    const prefix = prefixOf(text);
    if (prefix !== null) technicalByPrefix.set(prefix, (technicalByPrefix.get(prefix) ?? 0) + 1);
  }
  for (const { text, verdict } of rows) {
    if (verdict.category !== 'uncertain') continue;
    const prefix = prefixOf(text);
    if (prefix !== null && (technicalByPrefix.get(prefix) ?? 0) >= 2) {
      verdict.category = 'technical';
      if (!verdict.reasons.includes('cluster')) verdict.reasons.push('cluster');
    }
  }
}

/** Весь мод сразу: кроме оценки каждой строки — проход по общим префиксам `Prefix_` (1.x). */
export function classifyStrings(
  items: readonly { key: string; text: string; context?: StringContext }[],
): Map<string, ClassifiedString> {
  const rows = items.map((item) => ({
    key: item.key,
    text: item.text,
    verdict: classifyString(item.text, item.context),
  }));
  applyPrefixClustering(rows);
  return new Map(rows.map((row) => [row.key, row.verdict]));
}
