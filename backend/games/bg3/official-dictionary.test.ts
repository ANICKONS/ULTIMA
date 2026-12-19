import { describe, expect, it } from 'vitest';
import { bg3TaggedSpans, buildOfficialDictionary } from './official-dictionary';

const entry = (uid: string, text: string, version = '1') => ({ uid, version, text });

const STATS = [
  'new entry "Shout_RecklessAttack"',
  'type "SpellData"',
  'data "SpellType" "Shout"',
  'data "DisplayName" "h01;1"',
  'data "Description" "h07aa;2"',
  '',
  'new entry "BLINDED"',
  'type "StatusData"',
  'data "DisplayName" "h02;2"',
  '',
  'new entry "DEBUG_EMPTY"',
  'type "StatusData"',
  'data "DisplayName" "h03;1"',
  '',
  'new entry "WPN_Sword"',
  'type "Weapon"',
  'data "DisplayName" "h04;1"',
].join('\n');

const CLASSES = `<node id="ClassDescription">
  <attribute id="DisplayName" type="TranslatedString" handle="h05" version="1" />
</node>`;

describe('официальный словарь BG3', () => {
  const dictionary = buildOfficialDictionary({
    language: 'ru',
    fingerprint: 'fp',
    now: new Date('2026-12-12T00:00:00.000Z'),
    source: [
      entry('h01', 'Reckless Attack'),
      entry('h02', 'Blinded'),
      entry('h03', '%%% EMPTY'),
      entry('h04', 'Longsword'),
      entry('h05', 'Barbarian'),
      entry('h07aa', 'Attack recklessly. Gain advantage on [1].'),
      entry('d1', 'I trust you, friend.'),
      entry('t1', 'You are <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag>.'),
      entry('t2', 'Targets are <LSTag Type="Status" Tooltip="BLINDED">blinded</LSTag> now.'),
      entry('t3', 'It is <LSTag Tooltip="BLINDED">blinded</LSTag> again.'),
      entry(
        't4',
        'Two <LSTag Tooltip="BLINDED">blind</LSTag> <LSTag Tooltip="BLINDED">foes</LSTag>.',
      ),
      entry('u1', 'Long Rest'),
      entry('l1', 'Spells return after a <LSTag Tooltip="LongRest">Long Rest</LSTag>.'),
      entry('l2', 'Once per <LSTag Tooltip="LongRest">Long Rest</LSTag>.'),
      entry('l3', 'Until your next <LSTag Tooltip="LongRest">Long Rest</LSTag>.'),
      entry('s1', 'Until a <LSTag Tooltip="ShortRest">Short Rest</LSTag>.'),
      entry('s2', 'After a <LSTag Tooltip="ShortRest">Short Rest</LSTag>.'),
      entry('s3', 'Once per <LSTag Tooltip="ShortRest">Short Rest</LSTag>.'),
      entry('a1', 'Bonus to <LSTag Tooltip="AttackRoll">Attack Rolls</LSTag>.'),
      entry('a2', 'Penalty to <LSTag Tooltip="AttackRoll">Attack Rolls</LSTag>.'),
      entry('a3', 'Your <LSTag Tooltip="AttackRoll">Attack Rolls</LSTag> improve.'),
      entry('b1', 'You <LSTag Tooltip="BLIND">blind</LSTag> the target.'),
      entry('b2', 'Try to <LSTag Tooltip="BLIND">blind</LSTag> the target.'),
      entry('b3', 'Their <LSTag Tooltip="BLIND">blinding</LSTag> light.'),
      entry('b4', 'It can <LSTag Tooltip="BLIND">blind</LSTag> foes.'),
      entry('p0', 'Poisoned'),
      entry('p1', 'You are <LSTag Tooltip="POISONED">Poisoned</LSTag>.'),
      entry('w0', 'Slow'),
      entry('w1', 'It <LSTag Tooltip="SLOW">slows</LSTag> foes.'),
      entry('f0', 'Scorching Strike'),
      entry('f1', 'Damage from <LSTag Tooltip="FieryStrike">Scorching Strike</LSTag>.'),
    ],
    target: [
      entry('h01', 'Безрассудная атака'),
      entry('h02', 'Слепота', '1'),
      entry('h02', 'Слепота', '2'),
      entry('h03', 'ПУСТО'),
      entry('h04', 'Длинный меч'),
      entry('h05', 'Варвар'),
      entry('h07aa', 'Атакуйте безрассудно. Получите преимущество при [1].'),
      entry('d1', 'Я тебе доверяю, друг.'),
      entry('t1', 'Вы <LSTag Type="Status" Tooltip="BLINDED">ослеплены</LSTag>.'),
      entry('t2', 'Цели <LSTag Type="Status" Tooltip="BLINDED">ослеплены</LSTag>.'),
      entry('t3', 'Оно снова <LSTag Tooltip="BLINDED">ослеплено</LSTag>.'),
      entry(
        't4',
        'Два <LSTag Tooltip="BLINDED">слепых</LSTag> <LSTag Tooltip="BLINDED">врага</LSTag>.',
      ),
      entry('x1', 'Это безрассудная атака, а не Варвар и не варвар, просто варвар.'),
      entry('u1', 'Долгий отдых'),
      entry(
        'l1',
        'Заклинания возвращаются после <LSTag Tooltip="LongRest">долгого отдыха</LSTag>.',
      ),
      entry('l2', 'Раз за <LSTag Tooltip="LongRest">долгий отдых</LSTag>.'),
      entry('l3', 'До следующего <LSTag Tooltip="LongRest">долгого отдыха</LSTag>.'),
      entry('s1', 'До <LSTag Tooltip="ShortRest">короткого отдыха</LSTag>.'),
      entry('s2', 'После <LSTag Tooltip="ShortRest">короткого отдыха</LSTag>.'),
      entry('s3', 'Раз за <LSTag Tooltip="ShortRest">короткий отдых</LSTag>.'),
      entry('a1', 'Бонус к <LSTag Tooltip="AttackRoll">броскам атаки</LSTag>.'),
      entry('a2', 'Штраф к <LSTag Tooltip="AttackRoll">броскам атаки</LSTag>.'),
      entry('a3', 'Ваши <LSTag Tooltip="AttackRoll">броски атаки</LSTag> лучше.'),
      entry('b1', 'Вы <LSTag Tooltip="BLIND">ослепляете</LSTag> цель.'),
      entry('b2', 'Попробуйте <LSTag Tooltip="BLIND">ослепить</LSTag> цель.'),
      entry('b3', 'Их <LSTag Tooltip="BLIND">ослепляющий</LSTag> свет.'),
      entry('b4', 'Оно может <LSTag Tooltip="BLIND">ослепить</LSTag> врагов.'),
      entry('p0', 'Отравление'),
      entry('p1', 'Вы <LSTag Tooltip="POISONED">отравлены</LSTag>.'),
      entry('w0', 'Замедление'),
      entry('w1', 'Оно <LSTag Tooltip="SLOW">замедляет</LSTag> врагов.'),
      entry('f0', 'Жгучий удар'),
      entry('f1', 'Урон от <LSTag Tooltip="FieryStrike">«жгучего удара»</LSTag>.'),
    ],
    stats: [STATS],
    lsx: [{ folder: 'ClassDescriptions', text: CLASSES }],
  });

  it('имена — только из ссылок Stats и описаний, без служебных строк и оружия', () => {
    expect(dictionary.names.map((name) => [name.source, name.target, name.kinds])).toEqual([
      ['Barbarian', 'Варвар', ['class']],
      ['Blinded', 'Слепота', ['status']],
      ['Reckless Attack', 'Безрассудная атака', ['spell']],
    ]);
  });

  it('регистр в середине фразы — по официальному тексту', () => {
    const lower = Object.fromEntries(dictionary.names.map((name) => [name.source, name.lower]));
    expect(lower).toMatchObject({ Barbarian: true, 'Reckless Attack': true });
  });

  it('тексты описаний — всё, на что ссылаются Stats и описания; диалогов и служебных строк нет', () => {
    expect(dictionary.texts).toEqual([
      ['Reckless Attack', 'Безрассудная атака'],
      ['Blinded', 'Слепота'],
      ['Longsword', 'Длинный меч'],
      ['Barbarian', 'Варвар'],
      [
        'Attack recklessly. Gain advantage on [1].',
        'Атакуйте безрассудно. Получите преимущество при [1].',
      ],
    ]);
  });

  it('слово в теге — в начальной форме; тег, который в строке дважды, не считается', () => {
    expect(dictionary.tags).toEqual({
      // Целая строка игры «Long Rest» → «Долгий отдых», хотя в тегах чаще «долгого отдыха».
      LongRest: { 'long rest': 'долгий отдых' },
      // По окончаниям: прилагательное в именительном, множественное — «броски».
      ShortRest: { 'short rest': 'короткий отдых' },
      AttackRoll: { 'attack rolls': 'броски атаки' },
      // Кавычки названия остаются.
      FieryStrike: { 'scorching strike': '«жгучий удар»' },
      // Причастие и глагол — в форме из текста, хотя целые строки «Poisoned» → «Отравление»
      // и «Slow» → «Замедление»: существительное меняет часть речи.
      POISONED: { poisoned: 'отравлены' },
      SLOW: { slows: 'замедляет' },
      BLINDED: { blinded: 'ослеплены' },
      BLIND: { blind: 'ослепить', blinding: 'ослепляющий' },
    });
  });

  it('теги без Tooltip не дают ключа', () => {
    expect(
      bg3TaggedSpans(
        'A <LSTag Type="Image" Info="x"/> <LSTag Tooltip="Rage">rage</LSTag> <LSTag>b</LSTag>',
      ),
    ).toEqual([{ key: 'Rage', text: 'rage' }]);
  });
});
