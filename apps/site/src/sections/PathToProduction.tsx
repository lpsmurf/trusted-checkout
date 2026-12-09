import { Section } from '../components/Section'
import { PATH_TO_PRODUCTION } from '../lib/facts'

export function PathToProduction() {
  return (
    <Section id="production" eyebrow="Path to production" title="Five steps from testnet to mainnet">
      <ol className="max-w-3xl divide-y divide-hairline border-y border-hairline">
        {PATH_TO_PRODUCTION.map((t, i) => (
          <li key={i} className="grid grid-cols-[3rem_1fr] gap-4 py-5">
            <span className="font-mono text-[15px] text-accent">0{i + 1}</span>
            <p className="text-[17px]">{t}</p>
          </li>
        ))}
      </ol>
    </Section>
  )
}
