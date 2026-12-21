// Общее для модулей уроков: форматы модов игры, сводка редактора и «человек допечатал».
import type { GameDescriptor } from '@shared/games';
import { navigationStore, type Route } from '../../../app/navigation';
import { sessionStore } from '../../editor/editor-session';
import { activeWorkspace } from '../../modpacks/workspace/workspace-store';

export const always = (): boolean => true;

/** «pak, zip» — форматы модов игры для подсказки. */
export const formatsOf = (descriptor: GameDescriptor): string =>
  descriptor.sourceExtensions.map((item) => item.slice(1)).join(', ');

export const editorSummary = () => sessionStore.get()?.store?.getSummary() ?? null;

/** Открытый экран сборки: выбранный фильтр, область и числа строк; не открыт — `null`. */
export const modpackState = () => activeWorkspace.get()?.store.get() ?? null;

export const routeIs = (name: Route['name']): boolean => navigationStore.get().route.name === name;

/** Шаг «переведите строку» ждёт, пока человек допишет: столько без ввода. */
const TYPING_PAUSE_MS = 1_200;
let lastInput = 0;
let watching = false;

/** Следить за вводом: с начала урока, а не с первой проверки. */
export function watchInput(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('input', () => (lastInput = performance.now()), true);
}

/** Человек сейчас не печатает (ввод был давно или не был). */
export const typingSettled = (): boolean => performance.now() - lastInput > TYPING_PAUSE_MS;
