import { describe, expect, it } from 'vitest';
import { computeWindowBounds } from './window-bounds';

describe('computeWindowBounds', () => {
  it('Full HD при 100 %: стандартный размер 1440×900', () => {
    expect(computeWindowBounds({ width: 1920, height: 1032 })).toEqual({
      width: 1440,
      height: 900,
      minWidth: 960,
      minHeight: 600,
    });
  });

  it('1920×1080 при 150 % (рабочая область 1280×688 DIP): 90 % области, без повторного деления на масштаб', () => {
    expect(computeWindowBounds({ width: 1280, height: 688 })).toEqual({
      width: 1152,
      height: 619,
      minWidth: 960,
      minHeight: 600,
    });
  });

  it('маленький экран: минимум не больше рабочей области', () => {
    expect(computeWindowBounds({ width: 900, height: 560 })).toEqual({
      width: 900,
      height: 560,
      minWidth: 900,
      minHeight: 560,
    });
  });
});
