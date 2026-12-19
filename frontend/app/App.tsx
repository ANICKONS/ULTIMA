// Корень интерфейса: загрузка настроек и игр, тема, порядок первого запуска
// (соглашение → приветствие → хаб) и экран по маршруту.
import { useEffect, useLayoutEffect, useState } from 'react';
import { EULA_VERSION, type Settings } from '@shared/settings';
import { useModalOpen } from '../design/layers/layers';
import { Spinner } from '../design/primitives/Spinner';
import { EditorScreen } from '../features/editor/EditorScreen';
import { EulaWindow } from '../features/eula/EulaWindow';
import { GameScreen } from '../features/game/GameScreen';
import { HubScreen } from '../features/hub/HubScreen';
import { ModpackScreen } from '../features/modpacks/workspace/ModpackScreen';
import { SettingsWindow } from '../features/settings/SettingsWindow';
import { BeaconLayer } from '../features/lessons/BeaconLayer';
import { loadVersions } from '../features/lessons/beacons';
import { LessonLayer } from '../features/lessons/LessonLayer';
import { loadAccount } from '../features/account/account-store';
import { ActivityDock } from '../features/activity/ActivityDock';
import { loadUpdates } from '../features/updates/update-store';
import { UpdateWindow } from '../features/updates/UpdateWindow';
import { WelcomeScreen } from '../features/welcome/WelcomeScreen';
import { LocaleProvider } from '../locales/i18n';
import { ErrorBoundary } from './ErrorBoundary';
import { loadGames } from './games';
import { useRoute } from './navigation';
import { loadSettings, settingsStore, useSettings } from './settings';
import { Backdrop } from './shell/Backdrop';
import { Logo } from './shell/Logo';
import { TitleBar } from './shell/TitleBar';
import { ToastHost } from './shell/ToastHost';
import { useStore } from '../shared/store';

export function App() {
  const settings = useStore(settingsStore);
  const [failed, setFailed] = useState<unknown>(null);

  useEffect(() => {
    Promise.all([loadSettings(), loadGames()])
      // Версия прошлого запуска — для маячков новых функций; без неё маячков просто нет.
      .then(() => loadVersions().catch(() => undefined))
      .catch(setFailed);
    // Аккаунт не держит запуск: без него программа работает как у гостя.
    void loadAccount().catch(() => undefined);
    void loadUpdates().catch(() => undefined);
  }, []);

  if (failed !== null) {
    return (
      <div className="grid h-full place-items-center text-body text-fg-3">
        ULTIMA: {failed instanceof Error ? failed.message : 'startup failed'}
      </div>
    );
  }
  if (settings === null) {
    return (
      <div className="grid h-full place-items-center">
        <Spinner size={22} className="text-fg-3" />
      </div>
    );
  }
  return (
    <LocaleProvider language={settings.general.language}>
      <Shell />
    </LocaleProvider>
  );
}

function useDocumentTheme(settings: Settings): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.appearance.theme;
    root.dataset.motion = settings.appearance.motion;
    root.lang = settings.general.language;
  }, [settings.appearance.theme, settings.appearance.motion, settings.general.language]);
}

function Shell() {
  const settings = useSettings();
  const route = useRoute();
  const modalOpen = useModalOpen();
  useDocumentTheme(settings);

  const needsEula = (settings.onboarding.eulaAcceptedVersion ?? 0) < EULA_VERSION;
  const needsWelcome = !needsEula && !settings.onboarding.welcomeCompleted;
  const boot = needsEula || needsWelcome;
  const routeKey =
    route.name === 'game'
      ? `game:${route.gameId}`
      : route.name === 'editor'
        ? `editor:${route.projectId}`
        : route.name === 'modpack'
          ? `modpack:${route.modpackId}`
          : route.name;

  return (
    <>
      <Backdrop />
      <div className="relative z-10 flex h-full flex-col">
        <TitleBar minimal={boot} inert={modalOpen} />
        <main className="relative min-h-0 flex-1" inert={modalOpen}>
          <ErrorBoundary resetKey={routeKey}>
            {needsEula ? (
              <BrandScreen />
            ) : needsWelcome ? (
              <WelcomeScreen />
            ) : route.name === 'hub' ? (
              <HubScreen />
            ) : route.name === 'modpack' ? (
              <ModpackScreen
                key={route.modpackId}
                gameId={route.gameId}
                modpackId={route.modpackId}
              />
            ) : route.name === 'editor' ? (
              <EditorScreen
                key={route.projectId}
                gameId={route.gameId}
                projectId={route.projectId}
              />
            ) : (
              <GameScreen gameId={route.gameId} section={route.section} />
            )}
          </ErrorBoundary>
        </main>
      </div>
      <EulaWindow open={needsEula} />
      {!boot && <LessonLayer />}
      {!boot && <BeaconLayer />}
      <SettingsWindow />
      <UpdateWindow />
      {!boot && <ActivityDock />}
      <ToastHost />
    </>
  );
}

/** Фон под соглашением: знак ULTIMA в глубине. */
function BrandScreen() {
  return (
    <div className="grid h-full place-items-center opacity-30">
      <Logo size={220} glow />
    </div>
  );
}
