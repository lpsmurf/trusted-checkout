import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { Wordmark } from './Logo'
import { DASHBOARD } from '../lib/facts'

const nav = [
  { to: '/tutorial', label: 'Tutorial' },
  { to: '/deck', label: 'Deck' },
  { to: '/faq', label: 'FAQ' },
]

export function Header() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  useEffect(() => setOpen(false), [loc.pathname])

  const seeRun = (e: React.MouseEvent) => {
    e.preventDefault()
    if (loc.pathname !== '/') navigate('/#flow')
    else document.getElementById('flow')?.scrollIntoView()
  }

  const linkCls = ({ isActive }: { isActive: boolean }) => `rounded-full px-3 py-2 text-[15px] no-underline transition-colors ${isActive ? 'text-accent' : 'text-ink-2 hover:text-ink'}`

  return (
    <header className={`no-print sticky top-0 z-40 bg-white/95 backdrop-blur-[2px] transition-[border-color] ${scrolled ? 'border-b border-hairline' : 'border-b border-transparent'}`}>
      <div className="container-x flex h-16 items-center justify-between gap-4">
        <Wordmark />
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {nav.map(n => <NavLink key={n.to} to={n.to} className={linkCls}>{n.label}</NavLink>)}
          <a href={DASHBOARD} target="_blank" rel="noreferrer" className="rounded-full px-3 py-2 text-[15px] text-ink-2 no-underline hover:text-ink">Dashboard</a>
          <a href="/#flow" onClick={seeRun} className="btn btn-primary ml-2 !min-h-10 !px-5 !text-[15px]">See a live run</a>
        </nav>
        <button type="button" className="btn btn-ghost !min-h-10 !px-4 md:hidden" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(o => !o)}>
          Menu
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="container-x flex flex-col gap-1 border-t border-hairline pb-4 pt-2 md:hidden">
          {nav.map(n => <Link key={n.to} to={n.to} className="rounded-xl px-3 py-3 text-ink no-underline hover:bg-alt">{n.label}</Link>)}
          <a href={DASHBOARD} target="_blank" rel="noreferrer" className="rounded-xl px-3 py-3 text-ink no-underline hover:bg-alt">Dashboard</a>
          <a href="/#flow" onClick={seeRun} className="btn btn-primary mt-2">See a live run</a>
        </nav>
      )}
    </header>
  )
}
