import { Section } from '../components/Section'
import { RealSimTable } from '../components/RealSimTable'

export function RealVsSim() {
  return (
    <Section id="real" eyebrow="Real and simulated" title="What runs on testnet today, and what is simulated" intro="Every run labels each integration REAL or SIMULATED, in the terminal, in the run file and on the dashboard. Nothing is reported as on chain unless it was read back from the chain.">
      <RealSimTable />
    </Section>
  )
}
