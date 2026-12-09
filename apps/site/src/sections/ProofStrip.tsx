import CountUp from '../vendor/reactbits/CountUp'
import { Hash } from '../components/Hash'
import { Section } from '../components/Section'
import { Tag } from '../components/Tag'
import { PROOF_TXS, TESTS } from '../lib/facts'
import type { Run } from '../lib/run'

export function ProofStrip({ run }: { run: Run }) {
  const stats = [
    { n: TESTS.passed, label: `automated tests passing across ${TESTS.packages} packages` },
    { n: 8, label: 'CCD paid to the live store in the published run', suffix: ' CCD' },
    { n: 0, label: 'CCD network fee paid by the agent', suffix: ' CCD' },
    { n: run.chain.count, label: 'audit events in the published run' },
  ]
  return (
    <Section id="proof" eyebrow="Proof on testnet" title="Four transactions you can open yourself" intro="Each one is on Concordium testnet. Open it on CCDExplorer and compare it with the claim next to it.">
      <div className="card overflow-hidden">
        <table className="w-full border-collapse text-left text-[15px]">
          <caption className="sr-only">Testnet transactions and what each proves</caption>
          <thead className="hidden bg-alt md:table-header-group">
            <tr>
              <th scope="col" className="px-6 py-3 font-medium text-ink-2">Transaction</th>
              <th scope="col" className="px-6 py-3 font-medium text-ink-2">What it proves</th>
              <th scope="col" className="px-6 py-3 font-medium text-ink-2">Hash</th>
            </tr>
          </thead>
          <tbody>
            {PROOF_TXS.map(t => (
              <tr key={t.hash} className="block border-t border-hairline px-5 py-4 first:border-t-0 md:table-row md:p-0 md:first:border-t">
                <th scope="row" className="block font-semibold md:table-cell md:px-6 md:py-4 md:align-top">
                  <span className="flex flex-wrap items-center gap-2">{t.label} <Tag kind="REAL" /></span>
                </th>
                <td className="mt-1 block text-ink-2 md:table-cell md:px-6 md:py-4 md:align-top">{t.proves}</td>
                <td className="mt-2 block md:table-cell md:px-6 md:py-4 md:align-top"><Hash hash={t.hash} chars={14} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="mt-12 grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
        {stats.map(s => (
          <div key={s.label} className="border-l-2 border-accent pl-5">
            <dt className="order-2 mt-2 text-[15px] text-ink-2">{s.label}</dt>
            <dd className="font-display text-[40px] font-bold leading-none tracking-[-0.02em] md:text-[48px]">
              <CountUp to={s.n} duration={1.6} separator="," suffix={s.suffix ?? ''} />
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  )
}
