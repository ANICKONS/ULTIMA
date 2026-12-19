// Состояние оболочки: какое парящее окно открыто и откуда оно выросло.
import { createStore, useStore } from '../shared/store';

export type SettingsPage =
  'general' | 'appearance' | 'cloud' | 'ai' | 'account' | 'updates' | 'about';

interface UiState {
  settings: { open: boolean; page: SettingsPage; origin: HTMLElement | null };
}

export const uiStore = createStore<UiState>({
  settings: { open: false, page: 'general', origin: null },
});

export function openSettings(
  page: SettingsPage = 'general',
  origin: HTMLElement | null = null,
): void {
  uiStore.set((state) => ({ ...state, settings: { open: true, page, origin } }));
}

export function setSettingsPage(page: SettingsPage): void {
  uiStore.set((state) => ({ ...state, settings: { ...state.settings, page } }));
}

export function closeSettings(): void {
  uiStore.set((state) => ({ ...state, settings: { ...state.settings, open: false } }));
}

export function useUi<T>(select: (state: UiState) => T): T {
  return useStore(uiStore, select);
}
