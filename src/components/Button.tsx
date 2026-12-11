import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  children: ReactNode
}

const VARIANTS = {
  primary: 'bg-accent text-white hover:bg-accent-deep shadow-[0_1px_2px_rgb(20_22_26/0.2)]',
  secondary: 'bg-paper text-ink-2 ring-1 ring-line-strong hover:bg-shell',
  ghost: 'text-ink-2 hover:bg-shell-2',
  danger: 'bg-danger-tint text-danger hover:bg-danger/15',
}

const SIZES = {
  sm: 'h-8 px-3 text-[13px] rounded-[9px]',
  md: 'h-10 px-4 text-[14px] rounded-[11px]',
  lg: 'h-12 px-5 text-[15px] rounded-[12px]',
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'secondary', size = 'md', className = '', children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex shrink-0 select-none items-center justify-center gap-2 font-semibold transition-[background-color,color,transform,opacity] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
})
