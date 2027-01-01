import { describe, expect, it } from 'vitest';
import { MODPACK_FIX_ENGINE } from '@shared/modpacks';
import type { ModpackUnit } from '../../games/contract';
import { tagGrammar } from '../../translation/markup';
import { checkNative, checkTranslation, visualMarkup } from './analyzer';
import { fixRecord, renumber, sameNumbers, type FixInput } from './fixes';
import type { JournalRecord } from './journal';

const unit = (text: string, native: ModpackUnit['native'] = null, version = '1'): ModpackUnit => ({
  key: 'h1',
  text,
  hash: `#${text}`,
  version,
  mods: [0],
  vanilla: false,
  native,
  official: null,
});
const record = (s: string, t: string, o: JournalRecord['o'] = 'manual'): JournalRecord => ({
  k: 'h1',
  h: `#${s}`,
  s,
  t,
  o,
  e: 'model',
  ts: 1,
});
const fix = (input: FixInput) => fixRecord(tagGrammar, 'ru', input);
/** Перевод мода в очереди («устарел» или «с ошибкой»). */
const stale = (english: string, translation: string, version = '1') => {
  const item = unit(english, { text: translation, version: '1', mod: 0 }, version);
  return fix({
    unit: item,
    state: 'stale',
    record: undefined,
    nativeIssues: checkNative(tagGrammar, 'ru', item),
    issues: [],
  });
};
const tag = (tooltip: string, text: string) => `<LSTag Tooltip="${tooltip}">${text}</LSTag>`;

describe('исправить: числа', () => {
  it('меняет числа той же формы слова', () => {
    expect(renumber('ru', 'Lasts 2 turns.', 'Lasts 3 turns.', 'Длится 2 хода.')).toBe(
      'Длится 3 хода.',
    );
    // Кость и бонус: каждое число — однозначно.
    expect(
      renumber('ru', 'Deals 1d6+2 damage.', 'Deals 1d8+3 damage.', 'Наносит 1d6+2 урона.'),
    ).toBe('Наносит 1d8+3 урона.');
    // Плейсхолдер игры — не число.
    expect(renumber('ru', '[1] for 5 turns', '[1] for 10 turns', '[1] на 5 ходов')).toBe(
      '[1] на 10 ходов',
    );
  });

  it('не трогает, если меняется форма слова, текст или число не найти однозначно', () => {
    // 1 ход → 2 хода: слово рядом с числом стало бы неверным.
    expect(renumber('ru', 'Lasts 1 turn.', 'Lasts 2 turns.', 'Длится 1 ход.')).toBeNull();
    expect(renumber('ru', 'Lasts 2 turns.', 'Lasts 5 turns.', 'Длится 2 хода.')).toBeNull();
    // Изменились слова, а не только числа.
    expect(renumber('ru', 'Lasts 2 turns.', 'Lasts 3 rounds.', 'Длится 2 хода.')).toBeNull();
    // Числа в переводе нет или оно встречается не столько раз, сколько в оригинале.
    expect(renumber('ru', 'Lasts 2 turns.', 'Lasts 3 turns.', 'Длится два хода.')).toBeNull();
    expect(renumber('ru', 'Lasts 2 turns.', 'Lasts 3 turns.', 'Длится 2 хода, 2 раза.')).toBeNull();
    // Новое число уже есть в переводе — замену не отличить.
    expect(
      renumber('ru', 'Lasts 2 turns.', 'Lasts 3 turns.', 'Длится 2 хода (3 раунда).'),
    ).toBeNull();
    // Одно число оригинала стало двумя разными — какое где, не понять.
    expect(renumber('ru', '2 and 2', '3 and 4', '2 и 2')).toBeNull();
    expect(renumber('ru', 'Same 2', 'Same 2', 'То же 2')).toBeNull();
  });

  it('те же числа: без тегов и плейсхолдеров, в любом порядке', () => {
    expect(sameNumbers('Gain 2 and 5 <b>3</b> [1]', 'Получите 5 и 3, 2 [2]')).toBe(true);
    expect(sameNumbers('Lasts 4 turns.', 'Длится 2 хода.')).toBe(false);
    expect(sameNumbers('Roll 1.5', 'Бросок 1,5')).toBe(true);
  });
});

describe('исправить: строки', () => {
  it('оригинал изменился: разметка или числа — прежний перевод с источником', () => {
    const before = `Deals ${tag('Damage', 'damage')} for 2 turns.`;
    const markup = unit(`Deals ${tag('DamageNew', 'damage')} for 2 turns.`);
    expect(
      fix({
        unit: markup,
        state: 'changed',
        record: record(before, `Наносит ${tag('Damage', 'урон')} 2 хода.`, 'ai'),
        nativeIssues: [],
        issues: [],
      }),
    ).toMatchObject({
      draft: false,
      record: { t: `Наносит ${tag('DamageNew', 'урон')} 2 хода.`, o: 'ai', e: 'model' },
    });

    const numbers = unit(`Deals ${tag('Damage', 'damage')} for 3 turns.`);
    expect(
      fix({
        unit: numbers,
        state: 'changed',
        record: record(before, `Наносит ${tag('Damage', 'урон')} 2 хода.`),
        nativeIssues: [],
        issues: [],
      }),
    ).toMatchObject({
      draft: false,
      record: {
        k: 'h1',
        h: numbers.hash,
        s: numbers.text,
        t: `Наносит ${tag('Damage', 'урон')} 3 хода.`,
        o: 'manual',
      },
    });

    // Изменились слова — без движка не перевести.
    expect(
      fix({
        unit: unit('Heals the target.'),
        state: 'changed',
        record: record('Deals damage.', 'Наносит урон.'),
        nativeIssues: [],
        issues: [],
      }),
    ).toBeNull();
  });

  it('наш перевод с не той разметкой; оставленный перевод мода не трогается', () => {
    const wrapped = unit(`<b>Gain proficiency</b>`);
    const plain = 'Получите владение';
    const issues = checkTranslation(tagGrammar, 'ru', wrapped.text, plain);
    expect(issues).toEqual(['style']);
    expect(
      fix({
        unit: wrapped,
        state: 'translated',
        record: record(wrapped.text, plain),
        nativeIssues: [],
        issues,
      }),
    ).toMatchObject({ draft: false, record: { t: '<b>Получите владение</b>', o: 'manual' } });
    expect(
      fix({
        unit: wrapped,
        state: 'translated',
        record: record(wrapped.text, plain, 'native'),
        nativeIssues: [],
        issues,
      }),
    ).toBeNull();
    // Тег игры у слова, которого в переводе дословно нет, — сам не поставит.
    const ours = unit(`Gain ${tag('Proficiency', 'Proficiency')}.`);
    const broken = 'Вы получаете владение.';
    const markup = checkTranslation(tagGrammar, 'ru', ours.text, broken);
    expect(markup).toEqual(['markup']);
    expect(
      fix({
        unit: ours,
        state: 'translated',
        record: record(ours.text, broken),
        nativeIssues: [],
        issues: markup,
      }),
    ).toBeNull();
  });
});

describe('исправить: переводы модов из DIQ', () => {
  it('разметка — точно: пометки игры, лишний курсив, звёздочки, сломанный тег', () => {
    expect(
      stale(
        '[DC 10*] <i>Access the schedule by reading his thoughts.</i>  ←← on Pass',
        '[DC 10*] *Узнать, кто есть в списке, прочитав его мысли.*  ←← в Успех',
      ),
    ).toMatchObject({
      draft: false,
      record: {
        t: '[DC 10*] <i>Узнать, кто есть в списке, прочитав его мысли.</i>  ←← в Успех',
        o: 'native',
      },
    });
    expect(
      stale(
        "<i>'Abi, diabole, et nunquam redi.'</i> (Wyl +10)",
        '«Abi, diabole, et nunquam redi». (Уил +10)',
      )?.record.t,
    ).toBe('<i>«Abi, diabole, et nunquam redi».</i> (Уил +10)');
    expect(
      stale(
        "The druid had her reasons. Don't be so quick to judge.<br> (Wyl -3)(Kar +1)",
        'У Каги были свои причины. Не стоит торопиться осуждать ее. (Уил -3)(Кар +1)',
      )?.record.t,
    ).toBe('У Каги были свои причины. Не стоит торопиться осуждать ее.<br> (Уил -3)(Кар +1)');
    expect(
      stale(
        'You just wanted sex. I want more than that.<br> [DatingLaezel False]',
        'Тебе нужен был только секс. Я хочу большего. [встречаюсьЛаэзель Неправда]',
      )?.record.t,
    ).toBe('Тебе нужен был только секс. Я хочу большего.<br> [встречаюсьЛаэзель Неправда]');
    expect(
      stale(
        `Restoring <LSTag Type="ActionResource" Tooltip="SorceryPoint">Sorcery Points</LSTag>.`,
        `Восстанавливая lt;LSTag Type="ActionResource" Tooltip="SorceryPoint">очки чар</LSTag>.`,
      )?.record.t,
    ).toBe(`Восстанавливая <LSTag Type="ActionResource" Tooltip="SorceryPoint">очки чар</LSTag>.`);
  });

  it('то же, как выглядит в игре: два куска жирного через пробел, курсив вокруг пробела', () => {
    expect(visualMarkup('<b>YOUR</b> <b>LIFE. GIVE IT.</b>')).toBe('<b>YOUR LIFE. GIVE IT.</b>');
    expect(visualMarkup('How dare<i> </i>you')).toBe('How dare you');
    expect(visualMarkup('<i>Channel</i> <i>your strength.</i>')).toBe(
      '<i>Channel your strength.</i>',
    );
    expect(
      checkTranslation(
        tagGrammar,
        'ru',
        '[DC 20+Adv] <b>YOUR</b> <b>LIFE. GIVE IT.</b> (Sha +1) on Pass',
        '[DC 20+Adv] <b>ТВОЮ ЖИЗНЬ. ОТДАВАЙ КОЛЬЦО.</b> (Шэд +1) в Успех',
      ),
    ).toEqual([]);
    // Слово между кусками в переводе ушло: те же теги как есть — не ошибка, хотя склеились бы
    // только в переводе.
    expect(
      checkTranslation(
        tagGrammar,
        'ru',
        'Use this shard to <b>arcanize</b> the <b>headwear you have equipped</b>.<br><br>Grants <b>+[1]</b> to your <LSTag Type="Status" Tooltip="AMP_SHARD_INFO_SPELL_ACCURACY">spell accuracy</LSTag>.',
        'Используйте этот осколок, чтобы <b>зачаровать</b> <b>головной убор, который у вас надет</b>.<br><br>Дает <b>+[1]</b> к вашей <LSTag Type="Status" Tooltip="AMP_SHARD_INFO_SPELL_ACCURACY">точности заклинаний</LSTag>.',
      ),
    ).toEqual([]);
    // Жирный пропал — по-прежнему ошибка оформления.
    expect(
      checkTranslation(
        tagGrammar,
        'ru',
        'Use this shard to <b>arcanize</b> the <b>headwear</b>.',
        'Используйте этот осколок, чтобы зачаровать <b>головной убор</b>.',
      ),
    ).toEqual(['style']);
  });

  it('черновиком: только оформление или правленый оригинал с теми же числами', () => {
    const style = stale(
      '[DC 10] <i>Imagine yourself beheading the very </i>ghaik<i> that had infected you.</i>',
      '[DC 10] <i>Ты представляешь, как отрываешь голову тому самому гхайку, который тебя заразил.</i>',
    );
    expect(style).toMatchObject({
      draft: true,
      record: {
        t: '[DC 10] <i>Ты представляешь, как отрываешь голову тому самому гхайку, который тебя заразил.</i>',
        o: 'ai',
        e: MODPACK_FIX_ENGINE,
      },
    });
    expect(stale('Lasts 2 turns.', 'Длится 2 хода.', '3')).toMatchObject({
      draft: true,
      record: { t: 'Длится 2 хода.', o: 'ai', e: MODPACK_FIX_ENGINE },
    });
    // Числа разошлись — нужен новый перевод.
    expect(stale('Lasts 4 turns.', 'Длится 2 хода.', '3')).toBeNull();
    // Потерян тег игры — сам не исправит.
    expect(
      stale(
        `Your ${tag('HitPoints', 'hit point')} maximum increases by 1.`,
        'Ваш максимум очков здоровья увеличивается на 1.',
      ),
    ).toBeNull();
    // Копия оригинала — не перевод мода.
    expect(stale('Why do I feel joy here?', 'Why do I feel joy here?')).toBeNull();
  });
});
