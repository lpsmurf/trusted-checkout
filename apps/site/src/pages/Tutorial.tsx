import { useState } from 'react'
import { TabsIndicator, TabsList, TabsPanel, TabsRoot, TabsTab } from '../vendor/smoothui/tabs'
import { buildSteps, StepModes } from '../components/Artefacts'
import { CodeLine, Output } from '../components/CodeLine'
import { Tag } from '../components/Tag'
import { DEMO_OUTPUT, VERIFY_OUTPUT } from '../content/outputs'
import { CONTACT, DASHBOARD, ELIGIBILITY, PROOF_TXS, REPO_PUBLIC, explorer, repoDoc } from '../lib/facts'
import { sourceLabel, useRun } from '../lib/run'

function Watch() {
  const state = useRun()
  const steps = buildSteps(state.run)
  const [i, setI] = useState(0)
  const done = i >= steps.length
  const step = steps[Math.min(i, steps.length - 1)]
  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_1fr]">
      <ol className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="Progress">
        {steps.map((s, k) => (
          <li key={s.word}>
            <button type="button" onClick={() => setI(k)} aria-current={k === i ? 'step' : undefined} className={`w-full whitespace-nowrap rounded-xl px-4 py-2.5 text-left text-[15px] ${k === i ? 'bg-tint font-semibold text-ink' : k < i || done ? 'text-ink' : 'text-ink-2'} hover:bg-alt`}>
              <span className="mr-3 font-mono text-[12px] text-ink-2">0{k + 1}</span>{s.word}
            </button>
          </li>
        ))}
      </ol>
      <div className="card p-6 md:p-8" aria-live="polite">
        {!done ? (
          <>
            <p className="font-mono text-[13px] text-ink-2">Step {i + 1} of {steps.length}. {sourceLabel(state)}</p>
            <h3 className="mt-2 text-[26px] font-bold">{step.word}. {step.title}</h3>
            <p className="mt-3 text-ink-2">{step.body}</p>
            <div className="mt-4"><StepModes step={step} /></div>
            <div className="mt-5 rounded-xl border border-hairline bg-alt px-4 py-2">{step.artefact}</div>
          </>
        ) : (
          <>
            <h3 className="text-[26px] font-bold">That was the whole run</h3>
            <p className="mt-3 text-ink-2">Open the same run on the judge dashboard, or check the two transactions yourself.</p>
            <ul className="mt-5 space-y-2">
              <li><a className="link" href={DASHBOARD} target="_blank" rel="noreferrer">Judge dashboard</a></li>
              <li><a className="link" href={explorer(PROOF_TXS[2].hash)} target="_blank" rel="noreferrer">The x402 payment on CCDExplorer</a></li>
              <li><a className="link" href={explorer(PROOF_TXS[3].hash)} target="_blank" rel="noreferrer">The audit anchor on CCDExplorer</a></li>
            </ul>
          </>
        )}
        <div className="mt-6 flex gap-3">
          <button type="button" className="btn btn-ghost" onClick={() => setI(k => Math.max(0, k - 1))} disabled={i === 0}>Back</button>
          {!done
            ? <button type="button" className="btn btn-primary" onClick={() => setI(k => k + 1)}>{i === steps.length - 1 ? 'Finish' : 'Next'}</button>
            : <button type="button" className="btn btn-primary" onClick={() => setI(0)}>Start again</button>}
        </div>
      </div>
    </div>
  )
}

const offline = [
  { cmd: 'git clone https://github.com/lpsmurf/trusted-checkout && cd trusted-checkout', note: REPO_PUBLIC ? 'Needs Node 22 and pnpm 9. Run corepack enable if pnpm is missing.' : `Needs Node 22 and pnpm 9. The repository is available to judges on request at ${CONTACT}.` },
  { cmd: 'pnpm install', note: 'Installs the workspace. No keys or accounts are needed for the offline steps.' },
  { cmd: 'npm run demo', note: 'Runs the full scenario offline. Every integration is labelled SIMULATED.', out: DEMO_OUTPUT },
  { cmd: 'npm run demo:all', note: 'Runs the four scenarios one after another: happy path, unverified seller, quote drift and over budget, then the full run again.' },
  { cmd: 'npm run audit:verify && npm run audit:tamper-test', note: 'Checks the audit chain and passport of the latest run, then edits one old event in a copy and shows that verification fails.', out: VERIFY_OUTPUT },
  { cmd: 'npm run dashboard', note: 'Starts the dashboard for the latest run. Open the printed URL, http://localhost:4000 by default.' },
]

const envs = [
  ['REGISTRY_MODE', 'set to real for a live badge check'],
  ['SETTLEMENT_MODE', 'set to real to pay the store over x402'],
  ['ANCHOR_MODE', 'set to real to anchor the chain head'],
  ['STORE_URL', 'the store URL'],
  ['AGENT_BADGE', 'the buyer agent’s badge'],
  ['AGENT_WALLET', 'path to the agent account key export'],
  ['ANCHOR_WALLET', 'path to the account that pays for the anchor'],
  ['CONCORDIUM_NODE_URL', 'optional node override'],
  ['HUMAN_APPROVE', 'approves purchases above the threshold'],
]

function Offline() {
  return (
    <ol className="space-y-8">
      {offline.map((s, i) => (
        <li key={s.cmd} className="grid gap-3 md:grid-cols-[3rem_1fr]">
          <span className="font-mono text-[15px] text-accent">0{i + 1}</span>
          <div className="min-w-0">
            <CodeLine cmd={s.cmd} />
            <p className="mt-2 text-[15px] text-ink-2">{s.note}</p>
            {s.out && <Output text={s.out} label="Output from an offline run, trimmed" />}
          </div>
        </li>
      ))}
    </ol>
  )
}

function Testnet() {
  return (
    <div className="max-w-3xl space-y-8">
      <div className="rounded-[16px] border border-sim/25 bg-sim-bg p-5 text-[15px] text-ink">
        <p className="font-semibold text-sim">This moves testnet CCD</p>
        <p className="mt-1">Real mode signs and sends transactions on Concordium testnet from your accounts. Keep key exports on your own machine and never commit them.</p>
      </div>
      <ol className="space-y-6 text-[16px]">
        <li><span className="font-semibold">Create accounts.</span> <span className="text-ink-2">In Concordium Wallet for Web, set to testnet, create an owner account, a store account and an agent account, and request test CCD from the faucet for each.</span></li>
        <li><span className="font-semibold">Export the keys.</span> <span className="text-ink-2">Export each account key from the wallet settings. Each export is a .export file that stays on your machine.</span></li>
        <li><span className="font-semibold">Prove eligibility.</span> <span className="text-ink-2">As the owner, open the eligibility page for your agent badge, connect the wallet and approve the proof of 18+ and an allowed nationality. For the demo badge that is <a className="link" href={ELIGIBILITY} target="_blank" rel="noreferrer">this page</a>. The grant lasts 24 hours.</span></li>
        <li><span className="font-semibold">Set the environment and run.</span> <span className="text-ink-2">Set these variable names in your shell, with values from your own accounts, then run npm run demo followed by npm run audit:verify.</span></li>
      </ol>
      <div className="card overflow-hidden">
        <table className="w-full text-left text-[15px]">
          <caption className="sr-only">Environment variables for real mode</caption>
          <tbody>
            {envs.map(([k, v]) => (
              <tr key={k} className="border-t border-hairline first:border-t-0">
                <th scope="row" className="px-5 py-2.5 font-mono text-[14px] font-medium">{k}</th>
                <td className="px-5 py-2.5 text-ink-2">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[15px] text-ink-2">Full setup, from accounts to deploying your own store: {REPO_PUBLIC ? <a className="link" href={repoDoc('docs/RUNBOOK.md')}>docs/RUNBOOK.md</a> : <>docs/RUNBOOK.md in the repository</>}.</p>
    </div>
  )
}

export default function Tutorial() {
  return (
    <div className="section-y">
      <div className="container-x">
        <div className="max-w-3xl">
          <p className="eyebrow">Tutorial</p>
          <h1 className="mt-2 text-[40px] font-bold md:text-[56px]">Try it in 3 minutes</h1>
          <p className="mt-4 text-[18px] text-ink-2">Watch the published testnet run step by step, run the whole flow offline on your laptop, or connect your own testnet accounts.</p>
        </div>
        <TabsRoot defaultValue="watch" className="mt-12">
          <TabsList variant="pill" aria-label="Ways to try it" className="max-w-full overflow-x-auto">
            <TabsIndicator />
            <TabsTab value="watch">Watch</TabsTab>
            <TabsTab value="offline">Run offline</TabsTab>
            <TabsTab value="testnet">Run on testnet</TabsTab>
          </TabsList>
          <TabsPanel value="watch" animated className="!pt-10 !text-[17px] !text-ink"><Watch /></TabsPanel>
          <TabsPanel value="offline" animated className="!pt-10 !text-[17px] !text-ink">
            <p className="mb-8 flex flex-wrap items-center gap-2 text-ink-2">No keys and no network calls to Concordium. Every integration in these runs is <Tag kind="SIMULATED" /></p>
            <Offline />
          </TabsPanel>
          <TabsPanel value="testnet" animated className="!pt-10 !text-[17px] !text-ink"><Testnet /></TabsPanel>
        </TabsRoot>
      </div>
    </div>
  )
}
