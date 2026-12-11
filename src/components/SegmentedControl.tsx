type Option<T extends string> = { id: T; label: string; count?: number }

type Props<T extends string> = {
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
}

/** Small pill segmented control. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, className = '' }: Props<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`inline-flex items-center gap-0.5 rounded-full bg-shell-2 p-[3px] ${className}`}
    >
      {options.map((option) => {
        const active = option.id === value
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
              active ? 'bg-paper text-ink shadow-[0_1px_2px_rgb(20_22_26/0.12)]' : 'text-muted hover:text-ink'
            }`}
          >
            {option.label}
            {option.count ? <span className="text-[11px] tabular-nums text-faint">{option.count}</span> : null}
          </button>
        )
      })}
    </div>
  )
}
