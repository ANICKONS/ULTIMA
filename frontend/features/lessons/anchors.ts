// Якоря уроков: элементы, на которые показывает Искра. Метка ставится в коде самого элемента
// (`{...lessonAnchor('editor.pack')}`), список меток — здесь, поэтому опечатка в шаге урока не
// пройдёт проверку типов.
export type LessonAnchor =
  | 'help'
  | 'titlebar.profile'
  | 'titlebar.settings'
  | 'hub.games'
  | 'game.integration'
  | 'game.hub'
  | 'game.open'
  | 'game.projects'
  | 'game.tabs'
  | 'setup.language'
  | 'setup.name'
  | 'setup.author'
  | 'setup.create'
  | 'setup.cancel'
  | 'editor.table'
  | 'editor.side'
  | 'editor.tab.dictionary'
  | 'editor.tab.checks'
  | 'editor.progress'
  | 'editor.search'
  | 'editor.filters'
  | 'editor.parts'
  | 'editor.machine'
  | 'editor.acceptAll'
  | 'editor.redo'
  | 'editor.draftsNote'
  | 'editor.issues'
  | 'editor.auto'
  | 'editor.autoCard'
  | 'editor.autoEngines'
  | 'editor.autoStart'
  | 'editor.pack'
  | 'editor.packMenu'
  | 'modpacks.section'
  | 'modpacks.source'
  | 'modpacks.profiles'
  | 'modpacks.folder'
  | 'modpacks.folders'
  | 'modpack.mods'
  | 'modpack.packName'
  | 'modpack.rescan'
  | 'modpack.auto'
  | 'modpack.filters'
  | 'modpack.refine'
  | 'modpack.view.done'
  | 'modpack.view.checks'
  | 'modpack.changes'
  | 'modpack.menus'
  | 'modpack.rows'
  | 'modpack.detail'
  | 'modpack.bulk'
  | 'dictionary.section'
  | 'dictionary.official'
  | 'dictionary.search'
  | 'dictionary.add'
  | 'dictionary.terms'
  | 'dictionary.share'
  | 'editor.exit'
  | 'modpack.exit'
  | 'game.tab.projects'
  | 'game.tab.modpacks'
  | 'game.tab.dictionary'
  | 'settings.nav.ai'
  | 'settings.nav.cloud'
  | 'integration.next'
  | 'integration.tools'
  | 'integration.path'
  | 'integration.components'
  | 'integration.mo2'
  | 'ai.server'
  | 'ai.gpu'
  | 'ai.models'
  | 'cloud.service'
  | 'cloud.url'
  | 'cloud.key'
  | 'cloud.model';

export function lessonAnchor(id: LessonAnchor): { 'data-lesson': LessonAnchor } {
  return { 'data-lesson': id };
}

/**
 * Видимый элемент якоря: есть в документе, не нулевого размера и не внутри скрытой или
 * неактивной части (свёрнутая панель авто-перевода — `inert`).
 */
export function findAnchor(id: LessonAnchor): HTMLElement | null {
  return findAnchors(id)[0] ?? null;
}

/**
 * Все видимые элементы якоря. Урок обводит их вместе: так «Проекты» — это заголовок списка и
 * первый ряд карточек, а не весь длинный список.
 */
export function findAnchors(id: LessonAnchor): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (const element of document.querySelectorAll<HTMLElement>(`[data-lesson="${id}"]`)) {
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (element.closest('[inert], [aria-hidden="true"]') !== null) continue;
    found.push(element);
  }
  return found;
}
