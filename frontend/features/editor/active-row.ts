// Строка, в поле перевода которой последним был фокус: для панели «Словарь» (термины строки
// и вставка перевода термина в поле). Фокус ушёл на панель — строка остаётся той же.
import { createStore, useStore } from '../../shared/store';
import type { EditorStore } from './editor-store';

const activeRow = createStore<string | null>(null);

export function setActiveRow(key: string | null): void {
  activeRow.set(() => key);
}

export function useActiveRow(): string | null {
  return useStore(activeRow, (key) => key);
}

/**
 * Вставить текст в поле строки на место курсора (или вместо выделения) обычным вводом:
 * Ctrl+Z его отменяет. Поля нет на экране — текст дописывается в конец.
 */
export function insertIntoRow(store: EditorStore, key: string, text: string): void {
  const field = document.querySelector<HTMLTextAreaElement>(
    `textarea[data-key="${CSS.escape(key)}"]`,
  );
  if (field !== null) {
    field.focus({ preventScroll: true });
    if (document.execCommand('insertText', false, text)) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    store.setText(key, `${field.value.slice(0, start)}${text}${field.value.slice(end)}`);
    return;
  }
  const row = store.getRow(key);
  if (row === undefined) return;
  const glue = row.text === '' || /\s$/.test(row.text) ? '' : ' ';
  store.setText(key, `${row.text}${glue}${text}`);
}
