import { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import { cx, ICON } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { closeWindow, minimizeWindow, onMaximizedChanged, toggleMaximizeWindow } from '@platform/api/window.js'

function WindowButton({ label, danger = false, onClick, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx(
        'grid h-full w-[46px] place-items-center text-fg-2 transition-colors duration-fast focus-visible:outline-offset-[-2px]',
        // Windows 11 caption-button colours: neutral hover, system red for close.
        danger ? 'hover:bg-[#c42b1c] hover:text-white active:bg-[#c42b1c]/80' : 'hover:bg-white/10 hover:text-fg active:bg-white/5',
      )}
    >
      {children}
    </button>
  )
}

/** Minimize / maximize / close (no-ops in the browser mock). */
export function WindowControls() {
  const { t } = useLocale()
  const [maximized, setMaximized] = useState(false)

  useEffect(() => onMaximizedChanged((payload) => setMaximized(Boolean(payload?.maximized))), [])

  return (
    <div className="app-no-drag flex h-full shrink-0">
      <WindowButton label={t.titlebar.minimize} onClick={minimizeWindow}>
        <Minus {...ICON} aria-hidden />
      </WindowButton>
      <WindowButton label={maximized ? t.titlebar.restore : t.titlebar.maximize} onClick={toggleMaximizeWindow}>
        {maximized ? <Copy size={14} strokeWidth={1.75} aria-hidden className="-scale-x-100" /> : <Square size={13} strokeWidth={1.75} aria-hidden />}
      </WindowButton>
      <WindowButton label={t.titlebar.close} danger onClick={closeWindow}>
        <X {...ICON} aria-hidden />
      </WindowButton>
    </div>
  )
}
