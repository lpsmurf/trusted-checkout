import { Link } from 'react-router'
import { Glyph } from './Logo'
import { CONCORDIUM, CONTACT, HACKATHON, HFSP } from '../lib/facts'

export function Footer() {
  return (
    <footer className="no-print border-t border-hairline bg-white">
      <div className="container-x grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="max-w-sm">
          <div className="flex items-center gap-2.5">
            <Glyph size={24} />
            <span className="font-display font-bold tracking-[-0.02em]">Trusted Checkout</span>
          </div>
          <p className="mt-3 text-[15px] text-ink-2">Trusted Checkout by HFSP Labs. Built for the Concordium Trusted Agents Hackathon, December 2026. Runs on Concordium testnet.</p>
        </div>
        <div className="text-[15px]">
          <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-2">Contact</h2>
          <ul className="mt-3 space-y-2">
            <li><a className="link" href={`mailto:${CONTACT}`}>{CONTACT}</a></li>
            <li><a className="link" href={HFSP} target="_blank" rel="noreferrer">hfsp.xyz</a></li>
          </ul>
        </div>
        <div className="text-[15px]">
          <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-2">More</h2>
          <ul className="mt-3 space-y-2">
            <li><a className="link" href={CONCORDIUM} target="_blank" rel="noreferrer">Built on Concordium</a></li>
            <li><a className="link" href={HACKATHON} target="_blank" rel="noreferrer">The hackathon on Encode Club</a></li>
            <li><Link className="link" to="/licenses">Licences of vendored components</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  )
}
