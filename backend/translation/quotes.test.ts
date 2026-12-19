import { describe, expect, it } from 'vitest';
import { dropAddedQuotes } from './quotes';

describe('кавычки, которых нет в оригинале', () => {
  it('внутри метки: «Дальнего удара» → Дальнего удара', () => {
    expect(
      dropAddedQuotes(
        'Teleporting with <g1>Distant Strike</g1> is followed by making an attack.',
        'После телепортации с помощью <g1>«Дальнего удара»</g1> следует атака.',
      ),
    ).toBe('После телепортации с помощью <g1>Дальнего удара</g1> следует атака.');
    expect(dropAddedQuotes('Gain <g1>Rage</g1>.', 'Вы впадаете в <g1>"ярость"</g1>.')).toBe(
      'Вы впадаете в <g1>ярость</g1>.',
    );
  });

  it('вокруг метки и вокруг всего ответа', () => {
    expect(dropAddedQuotes('Cast <g1>Bless</g1>.', 'Сотворите «<g1>Благословение</g1>».')).toBe(
      'Сотворите <g1>Благословение</g1>.',
    );
    expect(dropAddedQuotes('Long Rest', '«Долгий отдых»')).toBe('Долгий отдых');
  });

  it('кавычки оригинала и кавычки внутри фразы остаются', () => {
    expect(dropAddedQuotes('The <g1>"Hero"</g1> title.', 'Титул <g1>«Герой»</g1>.')).toBe(
      'Титул <g1>«Герой»</g1>.',
    );
    expect(dropAddedQuotes('Say "<g1>yes</g1>".', 'Скажите «<g1>да</g1>».')).toBe(
      'Скажите «<g1>да</g1>».',
    );
    expect(dropAddedQuotes('"Run!" he said.', '«Беги!» — сказал он.')).toBe('«Беги!» — сказал он.');
    // Две пары — не обёртка всего текста.
    expect(dropAddedQuotes('A and B', '«А» и «Б»')).toBe('«А» и «Б»');
    // Разные кавычки по краям — не пара.
    expect(dropAddedQuotes('Gain <g1>Rage</g1>.', 'Вы впадаете в <g1>«ярость"</g1>.')).toBe(
      'Вы впадаете в <g1>«ярость"</g1>.',
    );
  });
});
