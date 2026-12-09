import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AccordionHeader, AccordionItem, AccordionPanel, AccordionRoot, AccordionTrigger } from '../vendor/smoothui/accordion'
import ButtonCopy from '../vendor/smoothui/button-copy'
import { SUBMISSION_TEXT } from '../content/submission'
import { CONTACT, DASHBOARD, PROOF_TXS, explorer } from '../lib/facts'

const faqs: { q: string, a: ReactNode }[] = [
  {
    q: 'What is stored about me?',
    a: <>You prove with a Concordium ID zero-knowledge proof that you are 18 or older and hold no nationality on the sanctions list. The store keeps the hash of that proof and an expiry. Your name, birth date and nationality never reach the store. The Accountability Passport and the audit log hold hashes and reason codes only.</>,
  },
  {
    q: 'What is real on testnet and what is simulated?',
    a: <>Real on testnet: the buyer agent registration, the store’s identity gate, the x402 payment and the audit anchor. Simulated: seller verification, which uses a local registry fixture because the demo sellers have no testnet badge yet, and the eSIM codes, which are testnet mock codes. The <Link className="link" to="/#real">full table</Link> lists every integration.</>,
  },
  {
    q: 'Who pays the network fee?',
    a: <>The store. Payments use sponsored transactions, so the store’s sponsor account pays the fee and the agent pays 0. You can see this on the <a className="link" href={explorer(PROOF_TXS[2].hash)} target="_blank" rel="noreferrer">payment transaction</a>.</>,
  },
  {
    q: 'What happens if a seller raises its price?',
    a: <>The agent asks the seller to confirm its quote just before paying. If the price went up, the policy firewall refuses it with the code QUOTE_INCREASED and the router moves to the next eligible seller. In the published run DriftMobile went from 7 to 11 CCD and was dropped for Atlas eSIM at 8 CCD.</>,
  },
  {
    q: 'What if the agent is compromised?',
    a: <>The mandate still bounds it: 20 CCD per purchase, 50 CCD in total, eSIM and airtime only, verified sellers only, and human approval above 15 CCD. Each payment challenge is bound to the recipient, amount, asset, purchase id and quote expiry, and the agent checks that the store’s 402 request matches the approved quote. The owner can revoke the mandate at any time.</>,
  },
  {
    q: 'How do I check a run myself?',
    a: <>Run npm run audit:verify to recompute the hash chain and check the passport. Then compare the chain head with the <a className="link" href={explorer(PROOF_TXS[3].hash)} target="_blank" rel="noreferrer">anchor transaction</a> on CCDExplorer. Running npm run audit:tamper-test edits an old event in a copy and shows the check failing.</>,
  },
  {
    q: 'Why CCD on testnet, and what changes on mainnet?',
    a: <>The demo pays in CCD from the testnet faucet. The same x402 code supports PLTs such as USDR and EURR. On mainnet the price is set in a regulated PLT stablecoin and a production x402 facilitator sponsors the fees.</>,
  },
  {
    q: 'Can I revoke a mandate?',
    a: <>Yes. A mandate has an expiry and a revoked flag. Both are checked when the mandate is loaded and again just before payment. Mandate limits are enforced by the policy engine off chain, and the mandate hash goes into the passport.</>,
  },
  {
    q: 'Is the payment held in escrow?',
    a: <>No funds are held by code. Settlement is a workflow with states from requested to completed, and failure states for blocked purchases, failed payments and failed deliveries. A refund after a failed delivery is manual today.</>,
  },
  {
    q: 'What does the dashboard show?',
    a: <>The <a className="link" href={DASHBOARD} target="_blank" rel="noreferrer">judge dashboard</a> shows the latest run: the mandate, the sellers and each policy decision, the payment, the audit events, the passport and the anchor. Every integration carries a REAL or SIMULATED label.</>,
  },
]

export default function Faq() {
  return (
    <div className="section-y">
      <div className="container-x grid gap-12 lg:grid-cols-[1fr_2fr]">
        <div>
          <p className="eyebrow">FAQ</p>
          <h1 className="mt-2 text-[40px] font-bold md:text-[56px]">Questions</h1>
          <p className="mt-4 text-ink-2">Something missing? Write to <a className="link" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
          <div className="mt-10 rounded-[16px] border border-hairline bg-alt p-5">
            <p className="font-semibold">Submission text</p>
            <p className="mt-1 text-[15px] text-ink-2">Copy the tagline and description from the hackathon submission.</p>
            <div className="mt-3 flex items-center gap-3">
              <ButtonCopy loadingDuration={0} onCopy={() => navigator.clipboard.writeText(SUBMISSION_TEXT)} />
              <span className="text-[15px]">Copy submission text</span>
            </div>
          </div>
        </div>
        <div>
          <h2 className="sr-only">Questions and answers</h2>
          <AccordionRoot defaultValue="faq-0" className="!rounded-[16px] !border-hairline !divide-hairline bg-white">
          {faqs.map((f, i) => (
            <AccordionItem key={f.q} value={`faq-${i}`}>
              <AccordionHeader>
                <AccordionTrigger className="!px-6 !py-5 !text-[17px] !font-semibold">{f.q}</AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel className="!text-[16px] !text-ink-2"><div className="max-w-[60ch] px-2 pb-1">{f.a}</div></AccordionPanel>
            </AccordionItem>
          ))}
        </AccordionRoot>
        </div>
      </div>
    </div>
  )
}
