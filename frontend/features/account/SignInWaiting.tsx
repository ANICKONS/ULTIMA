// «Ждём подтверждения входа»: где ждём (приложение Discord или браузер), переход на браузер и
// отмена. Одно и то же в приветствии, карточке аккаунта и панели авто-перевода.
import type { AccountStatus } from '@shared/account';
import { useT } from '../../locales/i18n';
import { cancelSignIn, signInWithBrowser, useAccount } from './account-store';

function waitingText(t: ReturnType<typeof useT>, via: AccountStatus['signInVia']): string {
  if (via === 'app') return t.account.waitingApp;
  if (via === 'browser') return t.account.waiting;
  return t.account.waitingStart;
}

/** Текст и ссылки строкой; обёртку (абзац, размер, цвет) задаёт место. */
export function SignInWaiting(props: { cancel?: boolean }) {
  const t = useT();
  const via = useAccount((state) => state.signInVia);
  const cancel = props.cancel ?? true;
  const cancelLink = (
    <button type="button" className="atp-link" onClick={() => void cancelSignIn()}>
      {t.account.cancel}
    </button>
  );
  // Ждём в приложении Discord: ссылки — отдельной строкой, чтобы фраза не рвалась.
  if (via === 'app') {
    return (
      <>
        {waitingText(t, via)}
        <span className="mt-0.5 block">
          <button type="button" className="atp-link" onClick={() => void signInWithBrowser()}>
            {t.account.useBrowser}
          </button>
          {cancel && <> · {cancelLink}</>}
        </span>
      </>
    );
  }
  return (
    <>
      {waitingText(t, via)}
      {cancel && <> {cancelLink}</>}
    </>
  );
}
