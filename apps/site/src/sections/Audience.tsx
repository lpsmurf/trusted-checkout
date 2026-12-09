import SpotlightCard from '../vendor/reactbits/SpotlightCard'
import { Section } from '../components/Section'

const cards = [
  { who: 'Merchants', line: 'Sell to agents and know a verified adult stands behind each one.', detail: 'The store checks the buyer’s badge in the Agent Registry and an eligibility grant from the owner’s Concordium ID proof before it returns a payment request.', span: 'md:col-span-7' },
  { who: 'Agent builders', line: 'Give your agent a budget, a seller allowlist rule and a receipt trail.', detail: 'The mandate sets a per-purchase cap, a total budget, categories, an approval threshold and an expiry. Every decision lands in the audit log with a reason code.', span: 'md:col-span-5' },
  { who: 'Principals', line: 'Approve once with a zero-knowledge proof. Nothing personal is stored.', detail: 'You prove you are 18 or older and hold no nationality on the sanctions list. The store keeps the proof hash and an expiry, and you can revoke the mandate.', span: 'md:col-span-12 lg:col-span-8 lg:col-start-3' },
]

export function Audience() {
  return (
    <Section id="audience" alt eyebrow="Who it is for" title="Three parties, one checkout">
      <div className="grid gap-5 md:grid-cols-12">
        {cards.map(c => (
          <SpotlightCard key={c.who} theme="light" spotlightColor="rgba(42, 91, 240, 0.10)" className={`!rounded-[16px] !border !border-hairline !bg-white !p-7 md:!p-8 ${c.span}`}>
            <h3 className="text-[15px] font-semibold uppercase tracking-[0.06em] text-accent" style={{ fontFamily: 'var(--font-sans)' }}>{c.who}</h3>
            <p className="mt-3 font-display text-[24px] font-bold leading-[1.25] tracking-[-0.02em] text-ink">{c.line}</p>
            <p className="mt-3 text-ink-2">{c.detail}</p>
          </SpotlightCard>
        ))}
      </div>
    </Section>
  )
}
