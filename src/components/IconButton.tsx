import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  children: ReactNode
  /** `onDark` for the rail and the scanner overlay. */
  variant?: 'plain' | 'onDark'
  size?: 'sm' | 'md'
}

/** Square icon button with an accessible name and a 40px touch target. */
export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton(
  { label, children, variant = 'plain', size = 'md', className = '', type = 'button', ...rest },
  ref,
) {
  const box = size === 'sm' ? 'size-8 rounded-[9px]' : 'size-9 rounded-[10px]'
  const tone =
    variant === 'onDark'
      ? 'text-white/70 hover:bg-white/10 hover:text-white'
      : 'text-muted hover:bg-shell-2 hover:text-ink'
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={`relative inline-grid shrink-0 place-items-center transition-[background-color,color,transform] duration-150 after:absolute after:-inset-1.5 after:content-[''] active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-30 ${box} ${tone} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
})
