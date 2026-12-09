import { Section } from '../components/Section'
import { Tag } from '../components/Tag'
import { REPO_PUBLIC, repoDoc } from '../lib/facts'

const blocked = [
  { ref: 'emp-003', why: 'grant expired' },
  { ref: 'emp-004', why: 'proof does not verify' },
  { ref: 'emp-005', why: 'over the per-recipient cap' },
  { ref: 'emp-006', why: 'invalid payout account' },
]

export function Payouts() {
  return (
    <Section id="payouts" alt>
      <div className="grid gap-12 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <p className="eyebrow">Second use</p>
          <h2 id="payouts-title" className="mt-2 text-[32px] font-bold md:text-[44px]">The same trust layer pays people</h2>
          <p className="mt-4 text-[18px] text-ink-2">Mandated payouts bound what an employer agent may pay out. Each recipient must have proven the same Concordium ID statement the store asks for. The mandate sets a cap per recipient and a cap per batch. A bad recipient is held with a reason code and the rest of the batch is paid. The batch ends in a Payout Passport.</p>
          <p className="mt-4 text-ink-2">Run it with <span className="font-mono text-[15px]">npm run demo:payroll</span>. {REPO_PUBLIC ? <a className="link" href={repoDoc('docs/payroll.md')}>Read the payouts doc.</a> : 'Details are in docs/payroll.md.'}</p>
        </div>
        <div className="card p-6">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display text-[18px] font-bold">Demo batch</p>
            <span className="flex items-center gap-2 text-[13px] text-ink-2">Recipient proofs <Tag kind="SIMULATED" /></span>
          </div>
          <ul className="mt-4 divide-y divide-hairline text-[15px]">
            <li className="flex items-center justify-between gap-3 py-2.5"><span className="font-mono">emp-001</span><Tag kind="ALLOWED">PAID</Tag></li>
            <li className="flex items-center justify-between gap-3 py-2.5"><span className="font-mono">emp-002</span><Tag kind="ALLOWED">PAID</Tag></li>
            {blocked.map(b => (
              <li key={b.ref} className="flex items-center justify-between gap-3 py-2.5">
                <span><span className="font-mono">{b.ref}</span> <span className="text-ink-2">{b.why}</span></span>
                <Tag kind="REFUSED">HELD</Tag>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  )
}
