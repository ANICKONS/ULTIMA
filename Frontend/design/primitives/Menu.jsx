import { Check } from 'lucide-react'
import { cx, ICON } from '../cx.js'
import { Popover } from './Popover.jsx'

/**
 * @typedef {object} MenuItem
 * @property {string} id
 * @property {string} label
 * @property {string} [hint]                       second line
 * @property {import('react').ComponentType<any>} [icon]
 * @property {import('react').ReactNode} [leading]  custom leading visual instead of `icon`
 * @property {import('react').ReactNode} [trailing]
 * @property {() => void} [onSelect]
 * @property {boolean} [danger]
 * @property {boolean} [disabled]
 * @property {boolean} [checked]                   renders a radio-like item when defined
 * @typedef {{ type: 'separator', id: string }} MenuSeparator
 */

const ITEM_SELECTOR = '[role^="menuitem"]:not([disabled])'

function moveFocus(event) {
  const items = [...event.currentTarget.querySelectorAll(ITEM_SELECTOR)]
  if (items.length === 0) return
  const index = items.indexOf(document.activeElement)
  const next = {
    ArrowDown: (index + 1) % items.length,
    ArrowUp: (index - 1 + items.length) % items.length,
    Home: 0,
    End: items.length - 1,
  }[event.key]
  if (next === undefined) return
  event.preventDefault()
  items[next].focus()
}

/**
 * Action menu on top of Popover with arrow-key navigation.
 * @param {object} props
 * @param {ReturnType<typeof import('./Popover.jsx').usePopover>} props.state
 * @param {(MenuItem | MenuSeparator)[]} props.items
 * @param {string} props.label
 * @param {string} [props.placement]
 * @param {string} [props.className]
 */
export function Menu({ state, items, label, placement = 'bottom-start', className }) {
  return (
    <Popover
      state={state}
      role="menu"
      label={label}
      placement={placement}
      onKeyDown={moveFocus}
      className={cx('flex min-w-48 flex-col p-1', className)}
    >
      {items.map((item) =>
        item.type === 'separator' ? (
          <div key={item.id} role="separator" className="my-1 h-px bg-line-subtle" />
        ) : (
          <MenuRow key={item.id} item={item} onDone={state.close} />
        ),
      )}
    </Popover>
  )
}

/** @param {{ item: MenuItem, onDone: () => void }} props */
function MenuRow({ item, onDone }) {
  const { icon: Icon, leading, checked } = item
  const radio = checked !== undefined
  return (
    <button
      type="button"
      role={radio ? 'menuitemradio' : 'menuitem'}
      aria-checked={radio ? checked : undefined}
      disabled={item.disabled}
      onClick={() => {
        onDone()
        item.onSelect?.()
      }}
      className={cx(
        'flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-body transition-colors duration-fast',
        'focus-visible:bg-surface-3 focus-visible:outline-none disabled:pointer-events-none disabled:text-fg-4',
        item.danger ? 'text-danger hover:bg-danger/10 focus-visible:bg-danger/10' : 'text-fg-2 hover:bg-surface-3 hover:text-fg',
      )}
    >
      {leading ?? (Icon && <Icon {...ICON} aria-hidden className="shrink-0" />)}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{item.label}</span>
        {item.hint && <span className="truncate text-label font-normal text-fg-3">{item.hint}</span>}
      </span>
      {item.trailing}
      {radio && <Check {...ICON} aria-hidden className={cx('shrink-0 text-accent', !checked && 'invisible')} />}
    </button>
  )
}
