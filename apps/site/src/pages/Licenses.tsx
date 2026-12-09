import { Section } from '../components/Section'

const rows = [
  { name: 'Threads, DecryptedText, CountUp, AnimatedList, SpotlightCard', from: 'React Bits, github.com/DavidHDev/react-bits', licence: 'MIT with Commons Clause' },
  { name: 'Accordion, Tabs, Button Copy', from: 'SmoothUI, github.com/educlopez/smoothui', licence: 'MIT' },
  { name: 'Plus Jakarta Sans, Inter, JetBrains Mono', from: 'Fontsource packages', licence: 'SIL Open Font License 1.1' },
]

export default function Licenses() {
  return (
    <Section id="licenses" title="Licences of vendored components" intro="These components are copied into the site source with a header naming their origin. The full list with upstream commits is in apps/site/src/vendor/VENDORED.md.">
      <ul className="max-w-3xl divide-y divide-hairline border-y border-hairline">
        {rows.map(r => (
          <li key={r.name} className="py-5">
            <p className="font-semibold">{r.name}</p>
            <p className="text-ink-2">{r.from}. Licence: {r.licence}.</p>
          </li>
        ))}
      </ul>
    </Section>
  )
}
