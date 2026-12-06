import { useDesignStrings } from '../strings.js'
import { Button } from './Button.jsx'
import { Modal } from './Modal.jsx'

/**
 * Two-button confirmation on top of Modal.
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onCancel
 * @param {() => void} props.onConfirm
 * @param {import('react').ReactNode} props.title
 * @param {import('react').ReactNode} [props.description]
 * @param {string} [props.confirmLabel]
 * @param {string} [props.cancelLabel]
 * @param {'primary' | 'danger'} [props.tone]
 * @param {boolean} [props.busy]
 */
export function ConfirmDialog({ open, onCancel, onConfirm, title, description, confirmLabel, cancelLabel, tone = 'primary', busy = false }) {
  const strings = useDesignStrings()
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      size="sm"
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel ?? strings.cancel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={busy} data-autofocus>
            {confirmLabel ?? strings.confirm}
          </Button>
        </>
      }
    />
  )
}
