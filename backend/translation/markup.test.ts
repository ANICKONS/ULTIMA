import { describe, expect, it } from 'vitest';
import { maskTags, unmaskTags, transferTags } from './markup';

const BLINDED = '<LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag>';
const DEX = '<LSTag Tooltip="Dexterity">Dexterity</LSTag>';
const ICON = '<LSTag Type="Image" Info="SoftWarning"/>';

// Строки в духе ванильной BG3 и модов: LSTag, иконки, переносы, плейсхолдеры, b/i/font.
const SAMPLES = [
  'Cinder Burst',
  `Deal [1] to all creatures within [2].<br>On a failed ${DEX} saving throw, targets are ${BLINDED} for 1 turn.${ICON}`,
  "<b>Cooldown:</b> 2 turns.<br/><i>Can't be used while <font color='#ff0000'>Silenced</font>.</i>",
  '  Leading and trailing spaces stay. ',
  'Values {0} and {1:F2} stay as they are.',
  '<LSTag Tooltip="ProficiencyBonus"/LSTag> odd self-closing form from mods',
  'Broken <b>nesting <i>here</b> stays atomic</i>',
  '[1]',
];

describe('маскирование разметки', () => {
  it('маска без перевода восстанавливается байт в байт', () => {
    for (const sample of SAMPLES) {
      const masked = maskTags(sample);
      expect(unmaskTags(masked, masked.text)).toEqual({ ok: true, text: sample, repaired: false });
    }
  });

  it('движок видит метки вместо тегов, атрибуты ему недоступны', () => {
    const masked = maskTags(SAMPLES[1] ?? '');
    expect(masked.text).toBe(
      'Deal [1] to all creatures within [2].<br>On a failed <g1>Dexterity</g1> saving throw, targets are <g2>Blinded</g2> for 1 turn.<x1/>',
    );
    expect(masked.text).not.toContain('Tooltip');
    expect(masked.hasText).toBe(true);
    expect(maskTags('[1]').hasText).toBe(false);
    expect(maskTags(ICON).hasText).toBe(false);
  });

  it('перевод с переставленными метками собирается обратно в теги игры', () => {
    const masked = maskTags(SAMPLES[1] ?? '');
    const result = unmaskTags(
      masked,
      'Наносит [1] всем существам в пределах [2].<br>При провале спасброска <g1>Ловкости</g1> цели получают <g2>ослепление</g2> на 1 ход.<x1/>',
    );
    expect(result).toEqual({
      ok: true,
      repaired: false,
      text: `Наносит [1] всем существам в пределах [2].<br>При провале спасброска <LSTag Tooltip="Dexterity">Ловкости</LSTag> цели получают <LSTag Type="Status" Tooltip="BLINDED">ослепление</LSTag> на 1 ход.${ICON}`,
    });
  });

  it('пробелы внутри меток и регистр от движка не мешают', () => {
    const masked = maskTags(SAMPLES[2] ?? '');
    const result = unmaskTags(
      masked,
      '< G1 >Перезарядка:</ g1 > 2 хода.<BR /><g2>Нельзя использовать в состоянии <g3>Безмолвие</g3>.</g2>',
    );
    expect(result).toMatchObject({
      ok: true,
      text: "<b>Перезарядка:</b> 2 хода.<br/><i>Нельзя использовать в состоянии <font color='#ff0000'>Безмолвие</font>.</i>",
    });
  });

  it('потерянная иконка в конце строки возвращается на место', () => {
    const masked = maskTags(`Ready.${ICON}`);
    expect(unmaskTags(masked, 'Готово.')).toEqual({
      ok: true,
      text: `Готово.${ICON}`,
      repaired: true,
    });
  });

  it('потерянная иконка в середине, метка, перенос или плейсхолдер — ошибка, без угадывания', () => {
    const middle = maskTags(`Before ${ICON} after.`);
    expect(unmaskTags(middle, 'До и после.')).toEqual({ ok: false, reason: 'markup' });

    const masked = maskTags(SAMPLES[1] ?? '');
    const lostSpan =
      'Наносит [1] в пределах [2].<br>При провале Ловкости цели <g2>ослеплены</g2>.<x1/>';
    const lostBreak =
      'Наносит [1] в пределах [2]. При провале <g1>Ловкости</g1> <g2>ослеплены</g2>.<x1/>';
    const lostPlaceholder =
      'Наносит урон в пределах [2].<br><g1>Ловкость</g1> <g2>ослеп</g2>.<x1/>';
    const twice = 'Наносит [1] [2].<br><g1>Ловкость</g1> <g1>ещё</g1> <g2>ослеп</g2>.<x1/>';
    const crossed = 'Наносит [1] [2].<br><g1>Ловкость <g2></g1>ослеп</g2>.<x1/>';
    const unknown = 'Наносит [1] [2].<br><g1>Л</g1> <g2>о</g2> <g3>лишняя</g3>.<x1/>';
    // Модель переписала обозначение из правил подсказки («<gN>…</gN>») — игра покажет его текстом.
    const notation = 'Наносит [1] [2].<br><g1>Л</g1> <g2>о</g2> <gN>ярости</gN>.<x1/>';
    for (const translated of [
      lostSpan,
      lostBreak,
      lostPlaceholder,
      twice,
      crossed,
      unknown,
      notation,
    ]) {
      expect(unmaskTags(masked, translated)).toEqual({ ok: false, reason: 'markup' });
    }
  });

  it('слово выпало из тега («ослепить нападающего <g2>.</g2>») — ошибка tag-empty', () => {
    const masked = maskTags(
      'You can take a <LSTag Tooltip="ReactionActionPoint">Reaction</LSTag> to make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.',
    );
    expect(masked.text).toBe(
      'You can take a <g1>Reaction</g1> to make the attacker <g2>Blinded</g2> for 1 turn.',
    );
    for (const translated of [
      'Вы можете совершить <g1>реакцию</g1>, чтобы на 1 ход ослепить нападающего <g2>.</g2>',
      'Вы можете совершить <g1>реакцию</g1>, чтобы на 1 ход ослепить нападающего.<g2></g2>',
      'Вы можете совершить <g1>реакцию</g1>, чтобы ослепить <g2> — </g2> нападающего.',
    ]) {
      expect(unmaskTags(masked, translated)).toEqual({ ok: false, reason: 'tag-empty' });
    }
    expect(
      unmaskTags(
        masked,
        'Вы можете совершить <g1>реакцию</g1>, чтобы на 1 ход <g2>ослепить</g2> нападающего.',
      ),
    ).toMatchObject({ ok: true });
    // В оригинале внутри тега только иконка — в переводе букв там и не ждём.
    const icon = maskTags('Use <b><LSTag Type="Image" Info="Icon"/></b> to cast.');
    expect(unmaskTags(icon, 'Нажмите <g1><x1/></g1>, чтобы применить.')).toMatchObject({
      ok: true,
    });
  });

  it('потерянный перенос в самом конце строки возвращается', () => {
    const masked = maskTags('Line one.<br>');
    expect(unmaskTags(masked, 'Первая строка.')).toEqual({
      ok: true,
      text: 'Первая строка.<br>',
      repaired: true,
    });
  });

  it('сломанная вложенность: парой становится только то, что закрыто по порядку', () => {
    // `<b>nesting <i>here</b> stays atomic</i>`: `</b>` пришёл раньше `</i>`, поэтому
    // `<b>` и `</b>` — теги без пары, а `<i>…</i>` — обычная пара.
    const masked = maskTags(SAMPLES[6] ?? '');
    expect(masked.pairs).toEqual([{ open: '<i>', close: '</i>' }]);
    expect(masked.atoms).toEqual(['<b>', '</b>']);
    expect(masked.text).toBe('Broken <x1/>nesting <g1>here<x2/> stays atomic</g1>');
  });
});

describe('перенос разметки в готовый перевод', () => {
  const tag = (tooltip: string, text: string) => `<LSTag Tooltip="${tooltip}">${text}</LSTag>`;

  it('поменялись атрибуты тега — тег перевода заменяется новым, даже если перевод переставил теги', () => {
    expect(
      transferTags(
        `Deals ${tag('DamageNew', 'damage')} to all.`,
        `Наносит ${tag('Damage', 'урон')} всем.`,
        `Deals ${tag('Damage', 'damage')} to all.`,
      ),
    ).toBe(`Наносит ${tag('DamageNew', 'урон')} всем.`);
    expect(
      transferTags(
        `${tag('A2', 'Alpha')} and ${tag('B2', 'Beta')}`,
        `${tag('B', 'Бета')} и ${tag('A', 'Альфа')}`,
        `${tag('A', 'Alpha')} and ${tag('B', 'Beta')}`,
      ),
    ).toBe(`${tag('B2', 'Бета')} и ${tag('A2', 'Альфа')}`);
  });

  it('добавили тег вокруг всего текста, иконку или перенос с краю, тег вокруг числа', () => {
    expect(transferTags(tag('Fireball', 'Fireball'), 'Огненный шар', 'Fireball')).toBe(
      tag('Fireball', 'Огненный шар'),
    );
    expect(
      transferTags(
        '<LSTag Type="Image" Info="Icon"/> Rest well<br>',
        'Хорошо отдохните',
        'Rest well',
      ),
    ).toBe('<LSTag Type="Image" Info="Icon"/> Хорошо отдохните<br>');
    expect(transferTags('Deals <b>5</b> damage.', 'Наносит 5 урона.', 'Deals 5 damage.')).toBe(
      'Наносит <b>5</b> урона.',
    );
  });

  it('слова изменились или тег в середине без опоры — переносить нельзя', () => {
    expect(
      transferTags(`Deals ${tag('D', 'fire')} damage`, 'Наносит урон огнём', 'Deals fire damage'),
    ).toBeNull();
    expect(
      transferTags(
        `Deals ${tag('D', 'damage')} now`,
        `Наносит ${tag('D', 'урон')}`,
        `Deals ${tag('D', 'damage')}`,
      ),
    ).toBeNull();
    // Число встречается в переводе дважды: какое обернуть, неизвестно.
    expect(transferTags('<b>5</b> of 5', '5 из 5', '5 of 5')).toBeNull();
  });

  it('перевод мода без прежнего английского: те же теги по порядку или новый тег с краю', () => {
    expect(
      transferTags(
        `You are ${tag('FRIGHTENED_NEW', 'Frightened')}.`,
        `Вы ${tag('FRIGHTENED', 'испуганы')}.`,
        null,
      ),
    ).toBe(`Вы ${tag('FRIGHTENED_NEW', 'испуганы')}.`);
    expect(transferTags(`${tag('X', 'Hello')}`, 'Привет', null)).toBe(tag('X', 'Привет'));
    // Лишний тег в переводе, которого нет в оригинале.
    expect(transferTags('Plain text', `${tag('X', 'Просто')} текст`, null)).toBeNull();
  });

  it('лишний перенос на краю перевода, которого в оригинале нет, убирается', () => {
    expect(transferTags('Ah... ah, good luck to you. ', 'А... а, удачи тебе.<br>', null)).toBe(
      'А... а, удачи тебе.',
    );
    expect(
      transferTags(
        'That... <i>thing</i>. It was speaking... in my head. ',
        'Эта... <i>тварь</i>. Она говорила... у меня в голове.<br>',
        null,
      ),
    ).toBe('Эта... <i>тварь</i>. Она говорила... у меня в голове.');
    // Перенос в оригинале есть — остаётся.
    expect(transferTags('Line<br>', 'Строка<br>', null)).toBe('Строка<br>');
  });

  it('переводы модов DIQ: лишний курсив и перенос убираются, тег у неизменного края встаёт', () => {
    // Курсив и перенос, которых в оригинале нет.
    expect(transferTags('Attack. (Lae -3)', '<i>Атаковать.</i> (Лаэ -3)', null)).toBe(
      'Атаковать. (Лаэ -3)',
    );
    expect(
      transferTags(
        '<i>Strike while Jaheira has them distracted.</i> (Jah +2)',
        '<i>Атаковать, пока Джахейра отвлекла их.</i><br> (Джа +2)',
        null,
      ),
    ).toBe('<i>Атаковать, пока Джахейра отвлекла их.</i> (Джа +2)');
    // Текст оригинала до метки или после неё — тот же в переводе: метка встаёт там же.
    expect(
      transferTags(
        "[DC 7] <i>Belt the words with a little flourish on 'Ao'.</i>",
        '[DC 7] Звучно пропеть слова, закончив небольшим глиссандо на «Ао».',
        null,
      ),
    ).toBe('[DC 7] <i>Звучно пропеть слова, закончив небольшим глиссандо на «Ао».</i>');
    expect(
      transferTags(
        "You're the fellow who wanted to become a two-legs, aren't you?<br> ←←",
        'Это же ты хотел стать двуногим, верно? ←←',
        null,
      ),
    ).toBe('Это же ты хотел стать двуногим, верно?<br> ←←');
    // Лишний LSTag — не трогаем: подсказку переводчик мог поставить нарочно.
    expect(transferTags('Plain text', `${tag('X', 'Просто')} текст`, null)).toBeNull();
  });
});
