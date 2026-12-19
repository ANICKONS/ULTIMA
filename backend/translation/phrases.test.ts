import { describe, expect, it } from 'vitest';
import { createGlossary } from './glossary';
import { englishStem, minePhrases, russianStem } from './phrases';

// Тексты игры с «falling damage» (как в BG3) и фон: «урон» встречается и без падения. Перевод —
// в начальной форме («урон», а не «урону»): Hy-MT3 переписывает форму из подсказки как есть.
const TEXTS: [string, string][] = [
  [
    'Rate of descent is slowed, granting <LSTag Tooltip="Immune">Immunity</LSTag> to Falling damage.',
    'Замедляет падение, даруя <LSTag Tooltip="Immune">невосприимчивость</LSTag> к урону от падения.',
  ],
  [
    'You and nearby allies gain <LSTag Tooltip="Immune">Immunity</LSTag> to Falling damage.',
    'Вы и ближайшие союзники получаете <LSTag Tooltip="Immune">невосприимчивость</LSTag> к урону от падения.',
  ],
  [
    'When you fall, you can use your reaction to gain <LSTag Tooltip="Resistant">Resistance</LSTag> to Falling damage.',
    'Вы можете потратить ответное действие, чтобы получить <LSTag Tooltip="Resistant">устойчивость</LSTag> к урону от падения.',
  ],
  [
    'Leap down unto a foe, knocking them Prone. You won’t take falling damage.',
    'Прыгнуть с высоты на противника, сбивая его с ног. Вы не получите урону от падения.',
  ],
  [
    'Your jump distance is tripled. Falling damage does not exist here.',
    'Дальность прыжка утраивается. Урона от падения здесь не существует.',
  ],
  [
    'While wearing these boots, falling damage is halved.',
    'В этих сапогах урон от падения уменьшается вдвое.',
  ],
  ['Deals [1] Fire damage to all enemies.', 'Наносит [1] урона огнем всем врагам.'],
  ['The target takes [1] damage.', 'Цель получает [1] урона.'],
  ['Hurl a mote of fire that deals [1] damage.', 'Бросает искру огня, нанося [1] урона.'],
];

describe('выражения из текстов игры', () => {
  it('основы: «falling» и «fall», «урону» и «урона» — одно слово', () => {
    expect(englishStem('Falling')).toBe(englishStem('fall'));
    expect(englishStem('damages')).toBe(englishStem('Damage'));
    expect(englishStem('status')).toBe('status');
    expect(russianStem('урону')).toBe(russianStem('урона'));
    expect(russianStem('очков')).toBe(russianStem('очки'));
  });

  it('«falling damage» → перевод из игры; общих слов и шаблонов нет', () => {
    const phrases = minePhrases(TEXTS);
    expect(phrases.find((phrase) => phrase.source === 'falling damage')).toMatchObject({
      key: 'fall damag',
      target: 'урон от падения',
      texts: 6,
    });
    // «урон» без падения — не перевод «falling damage», а «fire damage» встречается раз.
    expect(phrases.map((phrase) => phrase.source)).toEqual(['falling damage']);
  });

  it('почти одинаковые тексты — не основание: в них совпадает всё со всем', () => {
    const copies: [string, string][] = Array.from({ length: 6 }, (_, at) => [
      `Thisobald's Special Brew number ${at}. Now he can use it once.`,
      `Особое пойло Тисобальда номер ${at}. Теперь он может использовать его один раз.`,
    ]);
    expect(minePhrases(copies)).toEqual([]);
  });

  it('в строке мода «Fall Damage» находится по основам, свой термин главнее', () => {
    const phrases = minePhrases(TEXTS);
    const glossary = createGlossary({
      official: null,
      user: [],
      taggedSpans: () => [],
      phrases,
    });
    expect(glossary.find('Fall Damage Vulnerability')).toEqual([
      { source: 'Fall Damage', target: 'урон от падения', origin: 'official', tagged: false },
    ]);
    const own = createGlossary({
      official: null,
      user: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          source: 'Fall Damage',
          target: 'урон при падении',
          note: '',
          updatedAt: '2026-12-16T00:00:00.000Z',
        },
      ],
      taggedSpans: () => [],
      phrases,
    });
    expect(own.find('Fall Damage Vulnerability')).toEqual([
      { source: 'Fall Damage', target: 'урон при падении', origin: 'user', tagged: false },
    ]);
  });
});
