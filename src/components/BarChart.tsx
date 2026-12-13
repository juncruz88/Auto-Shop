type Props = {
  values: number[]
  labels: string[]
  /** Formats a bar's value for the tooltip. */
  format: (value: number) => string
  /** Bucket to draw in full colour, e.g. the day or hour we are in. */
  highlight?: number
  height?: number
}

/** Plain div bars — no chart library, and it reads fine on a phone. */
export function BarChart({ values, labels, format, highlight = -1, height = 164 }: Props) {
  const max = Math.max(0, ...values)
  const labelEvery = Math.max(1, Math.ceil(values.length / 8))

  return (
    <div>
      <div className="flex items-end gap-[2px]" style={{ height }}>
        {values.map((value, i) => (
          <div key={i} className="group relative flex h-full flex-1 items-end" title={`${labels[i]} — ${format(value)}`}>
            <div
              className={`w-full rounded-t-[3px] transition-colors ${
                value > 0
                  ? i === highlight
                    ? 'bg-accent'
                    : 'bg-accent/25 group-hover:bg-accent/55'
                  : 'bg-shell-2 group-hover:bg-line-strong'
              }`}
              style={{ height: value > 0 && max > 0 ? `${Math.max(4, (value / max) * 100)}%` : '3px' }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[2px]">
        {labels.map((label, i) => (
          <span key={i} className="flex-1 whitespace-nowrap text-center text-[10px] text-faint">
            {i % labelEvery === 0 ? label : ''}
          </span>
        ))}
      </div>
    </div>
  )
}
