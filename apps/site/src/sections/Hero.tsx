import { Link } from 'react-router'
import { HeroBackground } from '../components/HeroBackground'
import { Hash } from '../components/Hash'
import { Tag } from '../components/Tag'
import { ccd, fmtDateTime, sourceLabel, type RunState } from '../lib/run'

export function Hero({ state }: { state: RunState }) {
  const { run } = state
  const s = run.settlement
  const tx = s.txHash
  return (
    <section className="relative isolate overflow-hidden bg-white">
      <HeroBackground />
      <div className="container-x relative grid items-center gap-12 pb-20 pt-16 md:pt-24 lg:grid-cols-[1.25fr_1fr] lg:gap-16 lg:pb-28">
        <div>
          <p className="eyebrow">Built on Concordium testnet</p>
          <h1 className="mt-4 text-[40px] font-bold sm:text-[52px] lg:text-[62px]">Let your AI agent spend money. Prove every cent.</h1>
          <p className="mt-6 max-w-[38rem] text-[18px] text-ink-2">
            A registry badge shows that an agent exists. Trusted Checkout shows who stands behind it, what it may buy, which sellers it refused and where the money went, with every step checkable on chain.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <a href="#flow" className="btn btn-primary">Watch a live run</a>
            <Link to="/tutorial" className="btn btn-ghost">Try it in 3 minutes</Link>
          </div>
        </div>

        <aside className="card p-6 md:p-7" aria-label="Latest run">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-ink-2">{sourceLabel(state)}</p>
            <Tag kind={s.mode} />
          </div>
          <p className="mt-4 font-display text-[26px] font-bold tracking-[-0.02em]">Last run {ccd(s.amount.amount, s.amount.decimals)} {s.amount.asset} to {run.route.selected.sellerName}</p>
          <dl className="mt-5 space-y-3 text-[15px]">
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <dt className="text-ink-2">Payment</dt>
              <dd>{tx ? <Hash hash={tx} /> : <span className="font-mono">no transaction</span>}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <dt className="text-ink-2">Fee paid by the agent</dt>
              <dd className="font-mono">0 CCD</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <dt className="text-ink-2">Sellers asked</dt>
              <dd className="font-mono">{run.route.considered.length}, {run.route.considered.filter(c => c.rejected).length} refused</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <dt className="text-ink-2">Run time</dt>
              <dd className="font-mono text-[14px]">{fmtDateTime(run.generatedAt)}</dd>
            </div>
          </dl>
          {s.explorerUrl && <a className="link mt-5 inline-block text-[15px]" href={s.explorerUrl} target="_blank" rel="noreferrer">Open the payment on CCDExplorer</a>}
        </aside>
      </div>
    </section>
  )
}
