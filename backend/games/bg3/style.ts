// Стиль перевода BG3 на русский — по официальной локализации игры (Patch 8, декабрь 2026):
// - «ё» официальный текст почти не пишет: «еще» 6 725 строк против «ещё» 70, «ее» 6 267
//   против «её» 63, «ослеплен» — всегда без «ё». Остаётся «всё» (5 005): иначе «все» и «всё»
//   не различить. Поэтому в машинном переводе «ё» → «е», кроме «всё»/«всём»;
// - к игроку описания обращаются на «вы»: 1 756 строк с `[n]` или LSTag против 3 на «ты».
//   Диалоги — наоборот, на «ты» (51 тыс.), поэтому проверка только для строк с разметкой игры.
import type { TranslationStyle } from '../../translation/types';

const KEEP_YO = /^(всё|всём)$/i;
const YO_WORD = /[\p{L}]*[ёЁ][\p{L}]*/gu;
const INFORMAL =
  /(^|[^\p{L}])(ты|тебя|тебе|тобой|твой|твоя|твоё|твое|твои|твоего|твоей|твоему|твоим|твоих|твою)(?![\p{L}])/iu;
const ADDRESSES_PLAYER = /\byou(r|rs|rself)?\b/i;
const GAME_MARKUP = /\[\d+\]|<LSTag\b/i;

export const bg3Style: TranslationStyle = {
  polish(target, text) {
    if (target !== 'ru') return text;
    return text.replace(YO_WORD, (word) =>
      KEEP_YO.test(word) ? word : word.replace(/ё/g, 'е').replace(/Ё/g, 'Е'),
    );
  },

  warnings(target, source, text) {
    if (target !== 'ru') return [];
    if (ADDRESSES_PLAYER.test(source) && GAME_MARKUP.test(source) && INFORMAL.test(text)) {
      return ['informal'];
    }
    return [];
  },
};
