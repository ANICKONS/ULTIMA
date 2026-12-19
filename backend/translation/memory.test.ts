import { describe, expect, it } from 'vitest';
import { maskTags, maskTagsLike } from './markup';
import { createTranslationMemory, paragraphs, sentences } from './memory';

// Пример владельца (5R Fount of Moonlight): третий абзац первой строки и вся вторая строка —
// одно предложение, а перевод выходил разным.
const LONG =
  'A cool light wreathes your body for the duration, emitting light in a [1] radius.<br><br>You gain Resistance to[2], and your melee attacks deal an additional [3] on a hit.<br><br>In addition, when you take damage from a creature you can see within [4], you can take a <LSTag Type="ActionResource" Tooltip="ReactionActionPoint">Reaction</LSTag> to make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.';
const LONG_RU =
  'Прохладный свет окутывает ваше тело на время действия, излучая свет в радиусе [1].<br><br>Вы получаете устойчивость к [2], а ваши атаки ближнего боя при попадании наносят дополнительно [3].<br><br>Кроме того, когда вы получаете урон от существа, которое видите в пределах [4], вы можете совершить <LSTag Type="ActionResource" Tooltip="ReactionActionPoint">ответное действие</LSTag>, чтобы <LSTag Type="Status" Tooltip="BLINDED">ослепить</LSTag> нападающего на 1 ход.';
const SHORT =
  'When you take damage from a creature you can see within [1], you can take a <LSTag Type="ActionResource" Tooltip="ReactionActionPoint">Reaction</LSTag> to make the attacker <LSTag Type="Status" Tooltip="BLINDED">Blinded</LSTag> for 1 turn.';

function remember(source: string, target: string) {
  const memory = createTranslationMemory();
  const masked = maskTags(source);
  const translated = maskTagsLike(masked, target);
  expect(translated).not.toBeNull();
  memory.add(masked.text, translated ?? '');
  return memory;
}

describe('память переводов', () => {
  it('абзацы и предложения: точка с заглавной, не внутри метки', () => {
    expect(paragraphs('One. Two.<br><br>Three.')).toEqual(['One. Two.', 'Three.']);
    expect(sentences('Deal [1]. Then <g1>Mr. Smith</g1> heals. Done!')).toEqual([
      'Deal [1].',
      'Then <g1>Mr. Smith</g1> heals.',
      'Done!',
    ]);
  });

  it('похожий абзац другой строки — пример в метках и плейсхолдерах этой строки', () => {
    const memory = remember(LONG, LONG_RU);
    const examples = memory.examples(maskTags(SHORT).text, 2);
    expect(examples[0]).toMatchObject({
      source:
        'In addition, when you take damage from a creature you can see within [1], you can take a <g1>Reaction</g1> to make the attacker <g2>Blinded</g2> for 1 turn.',
      target:
        'Кроме того, когда вы получаете урон от существа, которое видите в пределах [1], вы можете совершить <g1>ответное действие</g1>, чтобы <g2>ослепить</g2> нападающего на 1 ход.',
    });
    expect(examples[0]?.similarity).toBeGreaterThan(0.85);
  });

  it('те же слова, но тегов другое число — пример без тегов', () => {
    const memory = remember(
      'While raging, you can use a <LSTag Tooltip="BonusActionPoint">bonus action</LSTag> to make one melee weapon attack against a target within [1].',
      'В ярости вы можете использовать <LSTag Tooltip="BonusActionPoint">бонусное действие</LSTag>, чтобы совершить одну рукопашную атаку оружием по цели в пределах [1].',
    );
    const examples = memory.examples(
      maskTags(
        'While raging, you can use a <LSTag Tooltip="BonusActionPoint">bonus action</LSTag> to make one <LSTag Tooltip="MeleeWeaponAttack">melee weapon attack</LSTag> against a target within [2].',
      ).text,
      1,
    );
    expect(examples).toEqual([
      expect.objectContaining({
        source:
          'While raging, you can use a bonus action to make one melee weapon attack against a target within [2].',
        target:
          'В ярости вы можете использовать бонусное действие, чтобы совершить одну рукопашную атаку оружием по цели в пределах [2].',
      }),
    ]);
  });

  it('та же строка с другими номерами плейсхолдеров и меток — готовый перевод', () => {
    const memory = remember(
      'Deal [1] to <LSTag Tooltip="Fire">fire</LSTag> foes within [2].',
      'Наносит [1] <LSTag Tooltip="Fire">огненным</LSTag> врагам в пределах [2].',
    );
    // Тот же текст как абзац другой строки: [3] и [4], метка третья.
    const other = maskTags(
      'Intro <LSTag Tooltip="A">a</LSTag> <LSTag Tooltip="B">b</LSTag> [1] [2].<br>Deal [3] to <LSTag Tooltip="Fire">fire</LSTag> foes within [4].',
    );
    expect(memory.exact(paragraphs(other.text)[1] ?? '')).toBe(
      'Наносит [3] <g3>огненным</g3> врагам в пределах [4].',
    );
    expect(memory.exact(maskTags('Deal [1] to foes within [2].').text)).toBeNull();
  });

  it('абзац и предложение, уже переведённые дословно так же, — в переводе как в первый раз', () => {
    const memory = remember(
      'Deal [1] extra damage.<br><br>Cannot cast or concentrate on spells.',
      'Наносит дополнительно [1] урона.<br><br>Не может насылать заклинания или сосредотачиваться на них.',
    );
    // Модель пересказала тот же абзац другими словами — берётся первый перевод.
    expect(
      memory.enforce(
        'Gain [1] speed.<br><br>Cannot cast or concentrate on spells.',
        'Получает [1] скорости.<br><br>Не может насылать заклинания или концентрироваться на них.',
      ),
    ).toBe(
      'Получает [1] скорости.<br><br>Не может насылать заклинания или сосредотачиваться на них.',
    );
    // Предложение внутри абзаца — так же.
    expect(
      memory.enforce('Deal [2] extra damage. Then rest.', 'Наносит еще [2] урона. Затем отдыхает.'),
    ).toBe('Наносит дополнительно [2] урона. Затем отдыхает.');
    // Число абзацев в переводе другое — ничего не трогаем.
    expect(memory.enforce('A.<br><br>Cannot cast or concentrate on spells.', 'Одно целое.')).toBe(
      'Одно целое.',
    );
  });

  it('число абзацев в переводе не сошлось — запоминается только строка целиком', () => {
    const memory = remember(
      'First part here.<br>Second part here.',
      'Первая и вторая часть вместе.',
    );
    expect(memory.size).toBe(1);
    expect(memory.exact(maskTags('First part here.').text)).toBeNull();
  });

  it('текст игры: дословно только целиком, его предложения — лишь примеры', () => {
    // Переводчик игры дописал в первое предложение подлежащее из контекста.
    const source =
      'Allergic to magic. If a spell or <g1>cantrip</g1> is cast close to the gremishka, it might react to the magic and trigger a random effect.';
    const target =
      'Гремишка страдает от аллергии на магию. Если рядом с гремишкой творится заклинание или <g1>фокус</g1>, он может отреагировать на это непредсказуемым образом.';
    const memory = createTranslationMemory();
    memory.add(source, target, { wholeOnly: true });
    expect(memory.exact(source)).toBe(target);
    expect(memory.exact('Allergic to magic.')).toBeNull();
    const line =
      'Allergic to magic. If a spell or <g1>cantrip</g1> is cast close to the creature, it might react to the magic and trigger a random effect.';
    const own =
      'Страдает аллергией на магию. Если рядом с существом творится заклинание или <g1>фокус</g1>, оно может отреагировать непредсказуемым образом.';
    expect(memory.enforce(line, own)).toBe(own);
    // Пример остаётся: формулировку игры модель видит.
    expect(memory.examples(line, 2)[0]?.target).toBe(target);

    // Тот же текст из проекта — дословно и по предложениям.
    const project = createTranslationMemory();
    project.add(source, target);
    expect(project.exact('Allergic to magic.')).toBe('Гремишка страдает от аллергии на магию.');
  });

  it('первый перевод — образец: повтор той же строки его не меняет', () => {
    const memory = createTranslationMemory();
    memory.add('Some long sentence to remember.', 'Первый перевод длинного предложения.');
    memory.add('Some long sentence to remember.', 'Другой перевод.');
    expect(memory.exact('Some long sentence to remember.')).toBe(
      'Первый перевод длинного предложения.',
    );
  });

  it('перевод с чужим тегом в память не попадает', () => {
    const masked = maskTags('Gain <LSTag Tooltip="A">a</LSTag>.');
    expect(maskTagsLike(masked, 'Получите <LSTag Tooltip="B">б</LSTag>.')).toBeNull();
  });
});
