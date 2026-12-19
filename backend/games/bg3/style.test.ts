import { describe, expect, it } from 'vitest';
import { bg3Style } from './style';

describe('стиль перевода BG3', () => {
  it('«ё» → «е», как в официальном тексте; «всё» остаётся', () => {
    expect(bg3Style.polish('ru', 'Ещё её ослеплённым. Всё и всём — Ёж.')).toBe(
      'Еще ее ослепленным. Всё и всём — Еж.',
    );
    expect(bg3Style.polish('uk', 'ещё')).toBe('ещё');
  });

  it('«ты» — замечание только в описании с разметкой игры и обращением к игроку', () => {
    const description = 'You gain [1] <LSTag Tooltip="Resistance">resistance</LSTag>.';
    expect(bg3Style.warnings('ru', description, 'Ты получаешь [1] устойчивость.')).toEqual([
      'informal',
    ]);
    expect(bg3Style.warnings('ru', description, 'Вы получаете [1] устойчивость.')).toEqual([]);
    // Диалог без разметки: на «ты» — как в игре.
    expect(bg3Style.warnings('ru', 'I trust you.', 'Я тебе доверяю.')).toEqual([]);
    expect(bg3Style.warnings('en', description, 'ты')).toEqual([]);
  });
});
