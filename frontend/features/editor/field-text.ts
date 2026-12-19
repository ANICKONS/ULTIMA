// Поле перевода: замена текста так, чтобы работала обычная отмена.
/**
 * Заменить текст поля через редактирование, а не через состояние: так работает обычная
 * отмена Ctrl+Z (в 1.x её ломал цикл состояния React, и была своя «отмена очистки»).
 */
export function replaceFieldText(
  field: HTMLTextAreaElement,
  text: string,
  fallback: () => void,
): void {
  field.focus({ preventScroll: true });
  field.select();
  const done =
    text === '' ? document.execCommand('delete') : document.execCommand('insertText', false, text);
  if (!done) fallback();
}
