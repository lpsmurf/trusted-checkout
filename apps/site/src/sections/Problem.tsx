import { Section } from '../components/Section'

const items = [
  'An agent with a wallet can pay anyone, for anything, as often as its key allows.',
  'A merchant selling to an agent cannot tell which person stands behind it or whether that person may buy.',
  'After a purchase, nobody outside the agent can check which sellers it considered, what it refused and why.',
]

export function Problem() {
  return (
    <Section id="problem" eyebrow="The problem" title="An Agent Registry proves that an agent exists. Someone still has to authorise the spending.">
      <ol className="grid gap-x-12 gap-y-8 md:grid-cols-3">
        {items.map((t, i) => (
          <li key={i} className="border-t-2 border-ink pt-5">
            <span className="font-mono text-[14px] text-accent">0{i + 1}</span>
            <p className="mt-3 text-[19px] leading-[1.5] text-ink">{t}</p>
          </li>
        ))}
      </ol>
    </Section>
  )
}
