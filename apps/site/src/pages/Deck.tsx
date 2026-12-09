import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Glyph } from '../components/Logo'
import { Tag } from '../components/Tag'
import { RealSimTable } from '../components/RealSimTable'
import { COMPONENTS_USED, CONTACT, PATH_TO_PRODUCTION, PROOF_TXS, TESTS } from '../lib/facts'
import { ccd, seller, useRun, type Run } from '../lib/run'

const PDF = '/trusted-checkout-deck.pdf'
const HAS_PDF = import.meta.env.VITE_DECK_PDF !== '0'

function Slide({ n, total, current, children, title }: { n: number, total: number, current: boolean, children: ReactNode, title: string }) {
  return (
    <section className={`deck-slide relative h-[720px] w-[1280px] flex-col overflow-hidden bg-white px-[88px] pb-[64px] pt-[72px] ${current ? 'is-current flex' : 'flex'}`} aria-label={`Slide ${n} of ${total}: ${title}`} aria-hidden={current ? undefined : true}>
      {children}
      <footer className="absolute inset-x-[88px] bottom-[32px] flex items-center justify-between text-[15px] text-ink-2">
        <span className="flex items-center gap-2"><Glyph size={20} /> Trusted Checkout by HFSP Labs</span>
        <span className="font-mono">{n} / {total}</span>
      </footer>
    </section>
  )
}

function H({ children }: { children: ReactNode }) {
  return <h2 className="max-w-[1000px] text-[56px] font-bold leading-[1.08]">{children}</h2>
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="mb-5 text-[18px] font-medium text-accent">{children}</p>
}

function slides(run: Run): { title: string, body: ReactNode }[] {
  const cheap = seller(run, 'CheapSIM')
  const drift = seller(run, 'DriftMobile')
  const atlas = run.route.selected
  const pay = PROOF_TXS[2]
  const anchor = PROOF_TXS[3]
  return [
    {
      title: 'Trusted Checkout',
      body: (
        <div className="flex h-full flex-col justify-center">
          <div className="flex items-center gap-4"><Glyph size={56} /><span className="font-display text-[28px] font-bold tracking-[-0.02em]">Trusted Checkout</span></div>
          <h1 className="mt-10 text-[84px] font-bold leading-[1.02]">Verified. Blocked. Rerouted. Paid. Proven.</h1>
          <p className="mt-8 text-[24px] text-ink-2">HFSP Labs. Concordium Trusted Agents Hackathon, December 2026.</p>
        </div>
      ),
    },
    {
      title: 'Problem',
      body: (
        <>
          <Kicker>The problem</Kicker>
          <H>Agents can pay. Nobody can check who authorised them or whether the seller was honest.</H>
          <ol className="mt-14 grid grid-cols-3 gap-10 text-[22px] leading-[1.45]">
            <li className="border-t-2 border-ink pt-5">An agent with a wallet can pay anyone.</li>
            <li className="border-t-2 border-ink pt-5">A merchant cannot tell who stands behind an agent.</li>
            <li className="border-t-2 border-ink pt-5">Afterwards, nobody can check what the agent refused and why.</li>
          </ol>
        </>
      ),
    },
    {
      title: 'What we built',
      body: (
        <>
          <Kicker>What we built</Kicker>
          <H>One checkout flow in five steps</H>
          <dl className="mt-12 space-y-4 text-[24px]">
            {[
              ['Verified', 'The owner proves 18+ and an allowed nationality. The agent holds a registry badge.'],
              ['Blocked', 'Sellers outside the mandate are refused with a reason code.'],
              ['Rerouted', 'A seller that raises its quote is dropped for the next one.'],
              ['Paid', 'x402 on Concordium, with the network fee paid by the store.'],
              ['Proven', 'A hash-chained audit log, anchored on testnet.'],
            ].map(([w, t]) => (
              <div key={w} className="grid grid-cols-[220px_1fr] items-baseline gap-6 border-t border-hairline pt-4">
                <dt className="font-display font-bold">{w}</dt><dd className="text-ink-2">{t}</dd>
              </div>
            ))}
          </dl>
        </>
      ),
    },
    {
      title: 'Live run',
      body: (
        <>
          <Kicker>The published testnet run</Kicker>
          <H>Three sellers asked. Two refused. One paid.</H>
          <div className="mt-12 grid grid-cols-3 gap-6">
            <div className="rounded-[16px] border border-hairline p-7">
              <p className="font-display text-[28px] font-bold">CheapSIM</p>
              <p className="mt-2 text-[22px] text-ink-2">{cheap ? ccd(cheap.originalQuote.price.amount) : '5'} CCD, cheapest</p>
              <p className="mt-6 font-mono text-[17px] text-refused">SELLER_NOT_VERIFIED</p>
            </div>
            <div className="rounded-[16px] border border-hairline p-7">
              <p className="font-display text-[28px] font-bold">DriftMobile</p>
              <p className="mt-2 text-[22px] text-ink-2">{drift ? ccd(drift.originalQuote.price.amount) : '7'} CCD, then {drift?.finalQuote ? ccd(drift.finalQuote.price.amount) : '11'} CCD</p>
              <p className="mt-6 font-mono text-[17px] text-refused">QUOTE_INCREASED</p>
            </div>
            <div className="rounded-[16px] border border-tint-border bg-tint p-7">
              <p className="font-display text-[28px] font-bold">{atlas.sellerName}</p>
              <p className="mt-2 text-[22px] text-ink-2">8 CCD, paid over x402</p>
              <p className="mt-6 font-mono text-[17px] text-real">ALLOWED</p>
            </div>
          </div>
          <p className="mt-8 text-[19px] text-ink-2">Payment <span className="font-mono text-ink">{pay.hash.slice(0, 24)}…</span> on CCDExplorer testnet. Seller verification in this demo uses a local registry fixture <Tag kind="SIMULATED" /></p>
        </>
      ),
    },
    {
      title: 'Identity without data',
      body: (
        <>
          <Kicker>Identity without data</Kicker>
          <H>The owner proves two facts. The store keeps a hash and an expiry.</H>
          <div className="mt-12 grid grid-cols-2 gap-10 text-[24px] leading-[1.45]">
            <div>
              <p className="font-display font-bold">Proven with a Concordium ID zero-knowledge proof</p>
              <ul className="mt-4 space-y-2 text-ink-2"><li>Age 18 or older</li><li>Nationality outside BY, CU, IR, KP, RU and SY</li></ul>
            </div>
            <div>
              <p className="font-display font-bold">Stored by the store</p>
              <ul className="mt-4 space-y-2 text-ink-2"><li>The proof hash</li><li>An expiry, 24 hours for the eligibility grant</li></ul>
            </div>
          </div>
        </>
      ),
    },
    {
      title: 'Proof anyone can check',
      body: (
        <>
          <Kicker>Proof anyone can check</Kicker>
          <H>{run.chain.count} audit events, one hash chain, one anchor on testnet</H>
          <ul className="mt-12 space-y-5 text-[24px]">
            <li className="grid grid-cols-[300px_1fr] gap-6 border-t border-hairline pt-4"><span className="font-display font-bold">Audit log</span><span className="text-ink-2">Every decision and state change, each event hashed with the one before.</span></li>
            <li className="grid grid-cols-[300px_1fr] gap-6 border-t border-hairline pt-4"><span className="font-display font-bold">Accountability Passport</span><span className="text-ink-2">One JSON file per purchase with no personal data.</span></li>
            <li className="grid grid-cols-[300px_1fr] gap-6 border-t border-hairline pt-4"><span className="font-display font-bold">RegisterData anchor</span><span className="text-ink-2">The chain head on testnet, read back and matched. <span className="font-mono text-[18px] text-ink">{anchor.hash.slice(0, 16)}…</span></span></li>
          </ul>
        </>
      ),
    },
    {
      title: 'Real and simulated',
      body: (
        <>
          <Kicker>Real and simulated</Kicker>
          <h2 className="text-[44px] font-bold leading-[1.1]">What runs on testnet and what is simulated</h2>
          <div className="mt-6 text-[15px] [&_th]:!py-2 [&_td]:!py-2"><RealSimTable compact /></div>
        </>
      ),
    },
    {
      title: 'Second use',
      body: (
        <>
          <Kicker>Second use</Kicker>
          <H>Mandated payouts. The same trust layer pays people.</H>
          <p className="mt-10 max-w-[980px] text-[26px] leading-[1.45] text-ink-2">An employer agent pays recipients who proved the same Concordium ID statement, under a cap per recipient and a cap per batch. In the demo batch 2 recipients are paid and 4 are held with a reason code. The batch ends in a Payout Passport.</p>
          <p className="mt-8 text-[19px] text-ink-2">Recipient proofs in the demo are fixtures <Tag kind="SIMULATED" /></p>
        </>
      ),
    },
    {
      title: 'Concordium components used',
      body: (
        <>
          <Kicker>Built on Concordium</Kicker>
          <H>Concordium components in the build</H>
          <ul className="mt-10 space-y-4 text-[22px] leading-[1.4]">
            {COMPONENTS_USED.map(c => <li key={c} className="border-t border-hairline pt-4">{c}</li>)}
          </ul>
        </>
      ),
    },
    {
      title: 'Path to production and the ask',
      body: (
        <div className="grid h-full grid-cols-[1.25fr_1fr] gap-14">
          <div>
            <Kicker>Path to production</Kicker>
            <ol className="space-y-3 text-[19px] leading-[1.4]">
              {PATH_TO_PRODUCTION.map((p, i) => <li key={i} className="grid grid-cols-[36px_1fr] gap-2 border-t border-hairline pt-3"><span className="font-mono text-accent">0{i + 1}</span><span>{p}</span></li>)}
            </ol>
          </div>
          <div className="flex flex-col">
            <Kicker>The ask</Kicker>
            <p className="font-display text-[36px] font-bold leading-[1.15] tracking-[-0.02em]">Pilot merchants selling digital goods to agents, and a listing for the store in the Agent Registry.</p>
            <p className="mt-8 text-[24px]">{CONTACT}</p>
            <p className="mt-2 text-[18px] text-ink-2">{TESTS.passed} automated tests passing. Runs on Concordium testnet.</p>
          </div>
        </div>
      ),
    },
  ]
}

export default function Deck() {
  const { n } = useParams()
  const navigate = useNavigate()
  const { run } = useRun()
  const list = slides(run)
  const total = list.length
  const index = Math.min(total, Math.max(1, Number(n) || 1)) - 1
  const go = useCallback((i: number) => navigate(`/deck/${Math.min(total, Math.max(1, i + 1))}`, { replace: true }), [navigate, total])
  const frame = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  useLayoutEffect(() => {
    const fit = () => {
      const w = window.innerWidth
      const h = window.innerHeight - 64
      setScale(Math.min(w / 1280, h / 720))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) {
        e.preventDefault()
        go(index + 1)
      }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) {
        e.preventDefault()
        go(index - 1)
      }
      if (e.key === 'Home') go(0)
      if (e.key === 'End') go(total - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, index, total])

  useEffect(() => { document.title = `Pitch deck ${index + 1} of ${total}, Trusted Checkout` }, [index, total])

  return (
    <div className="deck-root fixed inset-0 overflow-hidden bg-alt">
      <div className="no-print flex h-16 items-center justify-between gap-4 border-b border-hairline bg-white px-5">
        <Link to="/" className="flex items-center gap-2 text-[15px] font-medium text-ink no-underline"><Glyph size={22} /> Back to site</Link>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost !min-h-10 !px-4" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous slide">Previous</button>
          <span className="w-16 text-center font-mono text-[14px] text-ink-2" aria-live="polite">{index + 1} / {total}</span>
          <button type="button" className="btn btn-ghost !min-h-10 !px-4" onClick={() => go(index + 1)} disabled={index === total - 1} aria-label="Next slide">Next</button>
          {HAS_PDF && <a className="btn btn-primary !min-h-10 !px-4 max-sm:hidden" href={PDF} download>Download PDF</a>}
        </div>
      </div>
      <div ref={frame} className="deck-frame absolute left-1/2 top-16" style={{ width: 1280 * scale, height: 720 * scale, transform: 'translateX(-50%)' }}>
        <div className="deck-stage shadow-[0_0_0_1px_#D0D5DD]" style={{ transform: `scale(${scale})` }} onClick={e => {
          if ((e.target as HTMLElement).closest('a,button')) return
          go(index + 1)
        }}>
          {list.map((s, i) => (
            <Slide key={s.title} n={i + 1} total={total} current={i === index} title={s.title}>{s.body}</Slide>
          ))}
        </div>
      </div>
    </div>
  )
}
