import { Search, X } from 'lucide-react'
import { useDesignStrings } from '../strings.js'
import { Input } from './Input.jsx'
import { IconButton } from './IconButton.jsx'

/**
 * Search field with a clear button. Escape clears a non-empty value.
 * @param {object} props
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {string} props.label         accessible name
 * @param {string} [props.placeholder]
 * @param {string} [props.className]
 */
export function SearchInput({ value, onChange, label, placeholder, className }) {
  const strings = useDesignStrings()
  return (
    <Input
      type="search"
      icon={Search}
      value={value}
      aria-label={label}
      placeholder={placeholder}
      className={className}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && value) {
          event.stopPropagation()
          onChange('')
        }
      }}
      trailing={
        value ? (
          <IconButton icon={X} size="sm" label={strings.clear} className="-mr-1.5 h-6 w-6" onClick={() => onChange('')} />
        ) : null
      }
    />
  )
}
