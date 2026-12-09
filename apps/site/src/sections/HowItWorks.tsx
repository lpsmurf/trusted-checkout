import { Section } from '../components/Section'
import { usePrefersReducedMotion } from '../lib/motion'
import { REPO_PUBLIC, repoDoc } from '../lib/facts'

interface Node { id: string, x: number, y: number, title: string, sub: string, accent?: boolean }

const W = 184
const H = 68
const nodes: Node[] = [
  { id: 'owner', x: 16, y: 60, title: 'Owner', sub: 'Concordium ID proof' },
  { id: 'mandate', x: 236, y: 60, title: 'Mandate', sub: 'limits, expiry' },
  { id: 'agent', x: 456, y: 60, title: 'Buyer agent', sub: 'registry badge', accent: true },
  { id: 'router', x: 676, y: 60, title: 'Trust router', sub: 'quote, verify, confirm' },
  { id: 'policy', x: 896, y: 60, title: 'Policy firewall', sub: 'tc-policy/1.0.0' },
  { id: 'settle', x: 896, y: 272, title: 'x402 settlement', sub: 'Atlas store, testnet', accent: true },
  { id: 'audit', x: 676, y: 272, title: 'Audit log', sub: 'SHA-256 hash chain' },
  { id: 'passport', x: 456, y: 272, title: 'Passport', sub: 'JSON, no personal data' },
  { id: 'anchor', x: 236, y: 272, title: 'Anchor', sub: 'RegisterData on testnet', accent: true },
]

const c = (n: Node) => ({ x: n.x + W / 2, y: n.y + H / 2 })
const byId = (id: string) => nodes.find(n => n.id === id) as Node

const edges: [string, string][] = [
  ['owner', 'mandate'], ['mandate', 'agent'], ['agent', 'router'], ['router', 'policy'],
  ['policy', 'settle'], ['settle', 'audit'], ['audit', 'passport'], ['passport', 'anchor'],
]

function edgePath(a: Node, b: Node): string {
  const ca = c(a)
  const cb = c(b)
  if (a.y === b.y) {
    const dir = cb.x > ca.x ? 1 : -1
    return `M ${ca.x + dir * W / 2} ${ca.y} L ${cb.x - dir * W / 2} ${cb.y}`
  }
  return `M ${ca.x} ${ca.y + H / 2} L ${cb.x} ${cb.y - H / 2}`
}

const dotPath = (() => {
  const a = c(byId('agent'))
  const p = c(byId('policy'))
  const an = c(byId('anchor'))
  return `M ${a.x} ${a.y} L ${p.x} ${p.y} L ${p.x} ${an.y} L ${an.x} ${an.y}`
})()

export function HowItWorks() {
  const reduced = usePrefersReducedMotion()
  return (
    <Section id="how" alt eyebrow="How it works" title="From a proven owner to an anchored receipt" intro={<>The owner proves eligibility once and sets the mandate. The agent asks sellers for quotes, the policy firewall decides, the store is paid over x402, and every decision goes into the audit log. {REPO_PUBLIC ? <a className="link" href={repoDoc('docs/architecture.md')}>Read the architecture notes.</a> : 'The architecture notes are in docs/architecture.md in the repository.'}</>}>
      <div className="card hidden p-6 md:block">
        <svg viewBox="0 0 1096 372" className="h-auto w-full" role="img" aria-labelledby="arch-title arch-desc">
          <title id="arch-title">Trusted Checkout architecture</title>
          <desc id="arch-desc">Owner, mandate, buyer agent, trust router and policy firewall on the top row. x402 settlement, audit log, passport and anchor on the bottom row. A dot travels along the payment path from the buyer agent to the anchor.</desc>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#98A2B3" />
            </marker>
          </defs>
          <text x="16" y="34" fontSize="13" fill="#475467" fontFamily="Inter, sans-serif">Owner and agent side, off chain</text>
          <text x="236" y="368" fontSize="13" fill="#475467" fontFamily="Inter, sans-serif">Settlement and proof, checked against Concordium testnet</text>
          {edges.map(([a, b]) => <path key={a + b} d={edgePath(byId(a), byId(b))} stroke="#98A2B3" strokeWidth="1.5" fill="none" markerEnd="url(#arrow)" />)}
          <path d={dotPath} stroke="#2A5BF0" strokeOpacity="0.25" strokeWidth="2" strokeDasharray="4 6" fill="none" />
          {nodes.map(n => (
            <g key={n.id}>
              <rect x={n.x} y={n.y} width={W} height={H} rx="14" fill={n.accent ? '#E8EFFF' : '#FFFFFF'} stroke={n.accent ? '#C9D8FF' : '#D0D5DD'} />
              <text x={n.x + 16} y={n.y + 29} fontSize="16" fontWeight="700" fill="#101828" fontFamily="'Plus Jakarta Sans', Inter, sans-serif">{n.title}</text>
              <text x={n.x + 16} y={n.y + 50} fontSize="13" fill="#475467" fontFamily="Inter, sans-serif">{n.sub}</text>
            </g>
          ))}
          <circle r="6" fill="#2A5BF0" cx={reduced ? c(byId('settle')).x : undefined} cy={reduced ? c(byId('settle')).y - H / 2 - 4 : undefined}>
            {!reduced && <animateMotion dur="7s" repeatCount="indefinite" path={dotPath} keyPoints="0;1" keyTimes="0;1" calcMode="linear" />}
          </circle>
        </svg>
      </div>
      <ol className="space-y-3 md:hidden">
        {nodes.map((n, i) => (
          <li key={n.id} className={`flex items-baseline gap-4 rounded-2xl border px-5 py-4 ${n.accent ? 'border-tint-border bg-tint' : 'border-hairline bg-white'}`}>
            <span className="font-mono text-[13px] text-ink-2">{String(i + 1).padStart(2, '0')}</span>
            <span><span className="font-display font-bold">{n.title}</span><span className="block text-[15px] text-ink-2">{n.sub}</span></span>
          </li>
        ))}
      </ol>
    </Section>
  )
}
