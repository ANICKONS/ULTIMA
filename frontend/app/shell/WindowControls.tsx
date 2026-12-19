// Кнопки окна в стиле Windows 11, нарисованные приложением: в обеих темах заголовок
// окна — часть интерфейса (прозрачный поверх фона в «Жидком стекле»).
import { useEffect, useState } from 'react';
import { useT } from '../../locales/i18n';
import { call, subscribe } from '../../platform/ipc';
import { requestLeave } from '../navigation';

export function WindowControls() {
  const t = useT();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    void call('window:getState', {})
      .then((state) => setMaximized(state.maximized))
      .catch(() => undefined);
    return subscribe('window:state', (state) => setMaximized(state.maximized));
  }, []);

  const button =
    'app-no-drag grid h-full w-[46px] place-items-center text-fg-2 transition-colors duration-150';

  return (
    <div className="flex h-full">
      <button
        type="button"
        aria-label={t.titlebar.minimize}
        className={`${button} hover:bg-white/8 hover:text-fg`}
        onClick={() => void call('window:minimize', {})}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M0 5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? t.titlebar.restore : t.titlebar.maximize}
        className={`${button} hover:bg-white/8 hover:text-fg`}
        onClick={() =>
          void call('window:toggleMaximize', {}).then((state) => setMaximized(state.maximized))
        }
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path
              d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <rect
              x=".5"
              y=".5"
              width="9"
              height="9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label={t.titlebar.close}
        className={`${button} hover:bg-[#c42b1c] hover:text-white`}
        onClick={() => requestLeave(() => void call('window:close', {}))}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
    </div>
  );
}
