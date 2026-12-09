import type { ReactNode } from 'react'

interface Props { id?: string, alt?: boolean, eyebrow?: string, title?: ReactNode, intro?: ReactNode, children?: ReactNode, className?: string }

export function Section({ id, alt, eyebrow, title, intro, children, className = '' }: Props) {
  return (
    <section id={id} className={`section-y ${alt ? 'bg-alt' : 'bg-white'} ${className}`} aria-labelledby={id && title ? `${id}-title` : undefined}>
      <div className="container-x">
        {(eyebrow || title || intro) && (
          <div className="mb-12 max-w-3xl">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {title && <h2 id={id ? `${id}-title` : undefined} className="mt-2 text-[32px] font-bold md:text-[44px]">{title}</h2>}
            {intro && <div className="mt-4 text-[18px] text-ink-2">{intro}</div>}
          </div>
        )}
        {children}
      </div>
    </section>
  )
}
