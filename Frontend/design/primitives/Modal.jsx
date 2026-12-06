import { useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cx } from '../cx.js'
import { useLayer } from '../layers/useLayer.js'
import { useDesignStrings } from '../strings.js'
import { IconButton } from './IconButton.jsx'

const SIZE = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' }

/**
 * Modal dialog: focus is trapped inside and restored on close, the app root becomes inert,
 * Escape / overlay click close it (when it is the top layer).
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {import('react').ReactNode} [props.title]
 * @param {import('react').ReactNode} [props.description]
 * @param {import('react').ReactNode} [props.footer]
 * @param {keyof typeof SIZE} [props.size]
 * @param {boolean} [props.dismissible]   false while a blocking action runs
 */
export function Modal({ open, onClose, title, description, footer, size = 'md', dismissible = true, className, children }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null))
  const titleId = useId()
  const descriptionId = useId()
  const strings = useDesignStrings()
  useLayer({ open, onDismiss: dismissible ? onClose : undefined, containerRef: ref, modal: true })

  if (!open) return null
  return createPortal(
    <>
      <div aria-hidden className="fixed inset-0 z-overlay animate-fade-in bg-black/60 backdrop-blur-sm" />
      <div className="pointer-events-none fixed inset-0 z-modal grid place-items-center p-6">
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          aria-describedby={description ? descriptionId : undefined}
          tabIndex={-1}
          className={cx(
            'pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-xl border border-line',
            'bg-surface-1 shadow-modal animate-modal-in focus-visible:outline-none',
            SIZE[size],
            className,
          )}
        >
          {(title || dismissible) && (
            <header className="flex items-start gap-3 px-5 pb-2 pt-4">
              <div className="min-w-0 flex-1 pt-1">
                {title && <h2 id={titleId} className="text-title text-fg">{title}</h2>}
                {description && <p id={descriptionId} className="mt-1 text-body text-fg-3">{description}</p>}
              </div>
              {dismissible && <IconButton icon={X} label={strings.close} size="sm" onClick={onClose} className="-mr-1.5" />}
            </header>
          )}
          {children ? <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-2">{children}</div> : <div className="h-3" />}
          {footer && (
            <footer className="flex items-center justify-end gap-2 border-t border-line-subtle bg-surface-1 px-5 py-3">
              {footer}
            </footer>
          )}
        </div>
      </div>
    </>,
    document.body,
  )
}
