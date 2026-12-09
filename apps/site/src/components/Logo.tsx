import { Link } from 'react-router'

export function Glyph({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="8" fill="#2A5BF0" />
      <path d="M9.5 16.5l4.5 4.5 8.5-9.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <Link to="/" className="flex items-center gap-2.5 no-underline" aria-label="Trusted Checkout home">
      <Glyph />
      <span className="font-display text-[17px] font-bold tracking-[-0.02em] text-ink">Trusted Checkout</span>
    </Link>
  )
}
