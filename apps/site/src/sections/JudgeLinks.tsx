import { useState } from 'react'
import { Section } from '../components/Section'
import { DASHBOARD, DEMO_VIDEO, ELIGIBILITY, PROOF_TXS, REPO, REPO_PUBLIC, STORE, explorer, CONTACT } from '../lib/facts'

const HEX64 = /^[0-9a-f]{64}$/

export function JudgeLinks() {
  const [value, setValue] = useState('')
  const clean = value.trim().toLowerCase()
  const valid = HEX64.test(clean)
  return (
    <Section id="judges" alt eyebrow="For judges" title="Quick links">
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="card p-6 md:p-7">
          <ul className="grid gap-x-8 gap-y-3 text-[16px] sm:grid-cols-2">
            <li><a className="link" href={DASHBOARD} target="_blank" rel="noreferrer">Judge dashboard</a></li>
            <li><a className="link" href={STORE} target="_blank" rel="noreferrer">Live store, testnet</a></li>
            <li><a className="link" href={ELIGIBILITY} target="_blank" rel="noreferrer">Eligibility page for the demo badge</a></li>
            {PROOF_TXS.map(t => <li key={t.hash}><a className="link" href={explorer(t.hash)} target="_blank" rel="noreferrer">{t.label} on CCDExplorer</a></li>)}
            <li>{REPO_PUBLIC ? <a className="link" href={REPO} target="_blank" rel="noreferrer">Repository</a> : <span className="text-ink-2">Repository available to judges on request at <a className="link" href={`mailto:${CONTACT}`}>{CONTACT}</a></span>}</li>
            {DEMO_VIDEO && <li><a className="link" href={DEMO_VIDEO} target="_blank" rel="noreferrer">Demo video</a></li>}
          </ul>
        </div>
        <form className="card p-6 md:p-7" onSubmit={e => {
          e.preventDefault()
          if (valid) window.open(explorer(clean), '_blank', 'noopener')
        }}>
          <label htmlFor="hash" className="font-display text-[18px] font-bold">Check a hash</label>
          <p className="mt-1 text-[15px] text-ink-2">Paste a testnet transaction hash and open it on CCDExplorer. Nothing is sent to us.</p>
          <input id="hash" value={value} onChange={e => setValue(e.target.value)} spellCheck={false} autoComplete="off" placeholder="64 hex characters" className="mt-4 w-full rounded-[12px] border border-hairline px-4 py-3 font-mono text-[14px] outline-none focus:border-accent focus-visible:outline-2 focus-visible:outline-accent" aria-describedby="hash-hint" />
          <p id="hash-hint" className="mt-2 min-h-5 text-[13px] text-ink-2" aria-live="polite">{clean && !valid ? 'A transaction hash has 64 characters from 0 to 9 and a to f.' : ''}</p>
          {valid
            ? <a className="btn btn-primary mt-2" href={explorer(clean)} target="_blank" rel="noreferrer">Open on CCDExplorer</a>
            : <button type="submit" className="btn btn-primary mt-2 opacity-60" disabled>Open on CCDExplorer</button>}
        </form>
      </div>
    </Section>
  )
}
