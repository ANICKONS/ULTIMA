// Открытая вкладка левой панели редактора вне React: урок «Редактор» показывает «Мод»,
// «Словарь» и «Проверку» и открывает нужную сам, если человек был на другой.
import { createStore, useStore } from '../../shared/store';
import type { PanelTab } from './EditorPanel';

/** `null` — панель свёрнута до полосы вкладок. */
const panelStore = createStore<PanelTab | null>('mod');

export const panelTab = (): PanelTab | null => panelStore.get();

export function openPanelTab(tab: PanelTab | null): void {
  panelStore.set(() => tab);
}

export function usePanelTab(): PanelTab | null {
  return useStore(panelStore, (value) => value);
}
