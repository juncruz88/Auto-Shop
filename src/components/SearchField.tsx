import { Search, X } from 'lucide-react'

import { IconButton } from './IconButton'

const INPUT =
  'h-11 w-full rounded-[12px] border border-line-strong bg-[#fbfaf7] pr-10 pl-10 text-[15px] outline-none transition-[border-color,box-shadow] focus:border-accent/60 focus:bg-white focus:shadow-[0_0_0_3px_rgb(15_122_90/0.12)]'

type Props = {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  /** Makes Enter submit, e.g. to sell a typed barcode. */
  onSubmit?: () => void
  className?: string
}

/** Search box with a clear button, shared by the till and the item list. */
export function SearchField({ value, onChange, placeholder, label, onSubmit, className = '' }: Props) {
  const field = (
    <div className="relative">
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        className={INPUT}
      />
      {value && (
        <IconButton label="Clear search" size="sm" className="absolute top-1/2 right-2 -translate-y-1/2" onClick={() => onChange('')}>
          <X size={15} />
        </IconButton>
      )}
    </div>
  )

  if (!onSubmit) return <div className={className}>{field}</div>

  return (
    <form
      className={className}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      {field}
    </form>
  )
}
