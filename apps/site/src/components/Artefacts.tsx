import type { ReactNode } from 'react'
import { Hash } from './Hash'
import { Tag } from './Tag'
import { ccd, seller, type Run, type Mode } from '../lib/run'

export interface Step {
  word: string
  title: string
  body: string
  modes: { label: string, mode: Mode | 'REFUSED' }[]
  artefact: ReactNode
}

function Row({ k, children }: { k: string, children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,9rem)_1fr] border-t border-hairline py-2.5 text-[15px] first:border-t-0">
      <dt className="text-ink-2">{k}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[14px]">{children}</span>
}

function Code({ children, tone = 'refused' }: { children: string, tone?: 'refused' | 'real' }) {
  const cls = tone === 'refused' ? 'bg-refused-bg text-refused' : 'bg-real-bg text-real'
  return <span className={`inline-block max-w-full break-all rounded-md px-2 py-0.5 font-mono text-[13px] font-medium ${cls}`}>{children}</span>
}

export function buildSteps(run: Run): Step[] {
  const cheap = seller(run, 'CheapSIM')
  const drift = seller(run, 'DriftMobile')
  const sel = run.route.selected
  const s = run.settlement
  const m = run.mandate
  const d = m.decimals
  const unit = m.asset

  return [
    {
      word: 'Verified',
      title: 'A verified person stands behind the agent',
      body: `The owner proved with a Concordium ID zero-knowledge proof that they are 18 or older and hold no nationality on the sanctions list. The store keeps a hash and an expiry. The buyer agent carries badge ${run.buyer.badge} in the Agent Registry.`,
      modes: [{ label: 'Buyer badge check', mode: run.buyer.verification.mode }, { label: 'Owner ID proof', mode: run.principal.mode }],
      artefact: (
        <dl>
          <Row k="Badge"><Mono>{run.buyer.badge}</Mono></Row>
          <Row k="Registry check"><Mono>{run.buyer.verification.source}</Mono></Row>
          <Row k="Proven statement"><Mono>{run.principal.statement}</Mono></Row>
          <Row k="Mandate"><span>{ccd(m.maxPerPurchase, d)} {unit} per purchase, {ccd(m.totalBudget, d)} {unit} total, {m.allowedCategories.join(' and ')}, verified sellers only, no quote increases, human approval above {ccd(m.humanApprovalAbove, d)} {unit}</span></Row>
        </dl>
      ),
    },
    {
      word: 'Blocked',
      title: 'The cheapest seller is refused',
      body: `CheapSIM quoted the lowest price, ${cheap ? ccd(cheap.originalQuote.price.amount, d) : '5'} ${unit}. It is not in the registry, and the mandate allows verified sellers only. The policy firewall refused it with a stable reason code.`,
      modes: [{ label: 'Seller verification', mode: cheap?.verification.mode ?? 'SIMULATED' }],
      artefact: (
        <dl>
          <Row k="Seller"><span>CheapSIM</span></Row>
          <Row k="Quote"><Mono>{cheap ? ccd(cheap.originalQuote.price.amount, d) : '5'} {unit}</Mono></Row>
          <Row k="Verified"><Mono>{cheap?.verification.verified ? 'yes' : 'no'}</Mono></Row>
          <Row k="Decision"><Code>{cheap?.decision?.code ?? 'SELLER_NOT_VERIFIED'}</Code></Row>
        </dl>
      ),
    },
    {
      word: 'Rerouted',
      title: 'A seller that raises its price is dropped',
      body: `DriftMobile is verified and quoted ${drift ? ccd(drift.originalQuote.price.amount, d) : '7'} ${unit}. When the agent asked it to confirm, the price was ${drift?.finalQuote ? ccd(drift.finalQuote.price.amount, d) : '11'} ${unit}. The mandate forbids quote increases, so the router moved on to ${sel.sellerName}.`,
      modes: [{ label: 'Seller verification', mode: drift?.verification.mode ?? 'SIMULATED' }],
      artefact: (
        <dl>
          <Row k="Seller"><span>DriftMobile</span></Row>
          <Row k="Quote"><Mono>{drift ? ccd(drift.originalQuote.price.amount, d) : '7'} {unit} at first, {drift?.finalQuote ? ccd(drift.finalQuote.price.amount, d) : '11'} {unit} at confirmation</Mono></Row>
          <Row k="Decision"><Code>{drift?.decision?.code ?? 'QUOTE_INCREASED'}</Code></Row>
          <Row k="Selected instead"><span>{sel.sellerName}, {ccd(sel.finalQuote?.price.amount ?? sel.originalQuote.price.amount, d)} {unit}</span></Row>
        </dl>
      ),
    },
    {
      word: 'Paid',
      title: 'Paid over x402, fee covered by the store',
      body: s.mode === 'REAL'
        ? `${sel.sellerName} is the live store. It answered HTTP 402 and the agent paid ${ccd(s.amount.amount, s.amount.decimals)} ${s.amount.asset} over x402 on Concordium. The store paid the network fee, so the agent needs no gas.`
        : `${sel.sellerName} is the live store. This run simulated the ${ccd(s.amount.amount, s.amount.decimals)} ${s.amount.asset} x402 payment. A real run pays it on Concordium testnet with the fee paid by the store.`,
      modes: [{ label: 'x402 payment', mode: s.mode }],
      artefact: (
        <dl>
          <Row k="Amount"><Mono>{ccd(s.amount.amount, s.amount.decimals)} {s.amount.asset}</Mono></Row>
          <Row k="Paid to"><Mono>{s.payTo.slice(0, 14)}…</Mono></Row>
          <Row k="Transaction">{s.txHash && s.mode === 'REAL' ? <Hash hash={s.txHash} /> : <Mono>{s.txHash ?? 'none'}</Mono>}</Row>
          <Row k="Read back from chain"><Mono>{s.verifiedOnChain ? 'yes' : 'no'}</Mono></Row>
        </dl>
      ),
    },
    {
      word: 'Proven',
      title: 'Every step is in a hash chain anchored on testnet',
      body: run.anchor.mode === 'REAL'
        ? `The run wrote ${run.chain.count} audit events, each holding the hash of the one before. The chain head went on chain in a RegisterData transaction, which was read back and matched before it was reported.`
        : `The run wrote ${run.chain.count} audit events, each holding the hash of the one before. This run did not anchor its chain head. A real run puts it on chain with a RegisterData transaction.`,
      modes: [{ label: 'Audit anchor', mode: run.anchor.mode }],
      artefact: (
        <dl>
          <Row k="Audit events"><Mono>{run.chain.count}</Mono></Row>
          <Row k="Chain head"><Hash hash={run.chain.head} link={false} /></Row>
          <Row k="Anchor transaction">{run.anchor.txHash && run.anchor.mode === 'REAL' ? <Hash hash={run.anchor.txHash} /> : <Mono>not anchored in this run</Mono>}</Row>
          <Row k="Final state"><Mono>{run.passport.finalState}</Mono></Row>
        </dl>
      ),
    },
  ]
}

export function StepModes({ step }: { step: Step }) {
  return (
    <div className="flex flex-wrap gap-2">
      {step.modes.map(m => (
        <span key={m.label} className="inline-flex items-center gap-2 text-[13px] text-ink-2">
          {m.label} <Tag kind={m.mode} />
        </span>
      ))}
    </div>
  )
}
