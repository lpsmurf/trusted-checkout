import { useRef, useState } from 'react'
import { motion, useMotionValueEvent, useScroll } from 'motion/react'
import { buildSteps, StepModes, type Step } from '../components/Artefacts'
import { AuditLog } from '../components/AuditLog'
import { sourceLabel, type RunState } from '../lib/run'
import { usePrefersReducedMotion } from '../lib/motion'

function StepCard({ step, index }: { step: Step, index: number }) {
  return (
    <div className="card p-6 md:p-7">
      <p className="font-mono text-[13px] text-ink-2">Step {index + 1} of 5</p>
      <h3 className="mt-2 text-[24px] font-bold md:text-[28px]">{step.word}. {step.title}</h3>
      <p className="mt-3 text-ink-2">{step.body}</p>
      <div className="mt-4"><StepModes step={step} /></div>
      <div className="mt-5 rounded-xl border border-hairline bg-alt px-4 py-2">{step.artefact}</div>
    </div>
  )
}

function Pinned({ steps, state }: { steps: Step[], state: RunState }) {
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const [active, setActive] = useState(0)
  useMotionValueEvent(scrollYProgress, 'change', v => setActive(Math.min(4, Math.max(0, Math.floor(v * 5)))))
  const step = steps[active]
  return (
    <div ref={ref} className="relative hidden lg:block" style={{ height: `${steps.length * 75}vh` }}>
      <div className="sticky top-16 flex min-h-[calc(100vh-4rem)] items-center py-10">
        <div className="grid w-full grid-cols-[17rem_1fr] gap-14">
          <ol className="space-y-1" aria-label="Five steps">
            {steps.map((s, i) => (
              <li key={s.word}>
                <button
                  type="button"
                  onClick={() => {
                    const el = ref.current
                    if (!el) return
                    const top = el.getBoundingClientRect().top + window.scrollY
                    window.scrollTo({ top: top + (el.offsetHeight - window.innerHeight) * ((i + 0.5) / 5) })
                  }}
                  aria-current={i === active ? 'step' : undefined}
                  className={`flex w-full items-baseline gap-4 rounded-xl px-4 py-3 text-left transition-colors ${i === active ? 'bg-tint' : 'hover:bg-alt'}`}
                >
                  <span className={`font-mono text-[13px] ${i === active ? 'text-accent' : 'text-ink-2'}`}>0{i + 1}</span>
                  <span className={`font-display text-[24px] font-bold tracking-[-0.02em] ${i === active ? 'text-ink' : 'text-ink-2'}`}>{s.word}</span>
                </button>
              </li>
            ))}
            <li className="px-4 pt-4 text-[13px] text-ink-2">{sourceLabel(state)}</li>
          </ol>
          <motion.div key={active} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}>
            <StepCard step={step} index={active} />
          </motion.div>
        </div>
      </div>
    </div>
  )
}

export function Flow({ state }: { state: RunState }) {
  const steps = buildSteps(state.run)
  const reduced = usePrefersReducedMotion()
  return (
    <section id="flow" className="section-y bg-alt" aria-labelledby="flow-title">
      <div className="container-x">
        <div className="max-w-3xl">
          <p className="eyebrow">One real run, five steps</p>
          <h2 id="flow-title" className="mt-2 text-[32px] font-bold md:text-[44px]">Verified. Blocked. Rerouted. Paid. Proven.</h2>
          <p className="mt-4 text-[18px] text-ink-2">The agent had a 20 CCD per purchase limit and asked three sellers for a Europe eSIM. Each step below shows the record the run produced, read from its published run file.</p>
        </div>
        <div className="mt-12">
          {reduced ? null : <Pinned steps={steps} state={state} />}
          <ol className={`space-y-5 ${reduced ? '' : 'lg:hidden'}`}>
            {steps.map((s, i) => <li key={s.word}><StepCard step={s} index={i} /></li>)}
            <li className="text-[13px] text-ink-2">{sourceLabel(state)}</li>
          </ol>
        </div>
        <div className="mt-16 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-start">
          <div className="min-w-0 max-w-md">
            <h3 className="text-[26px] font-bold">The audit log of that run</h3>
            <p className="mt-3 text-ink-2">Each event carries the hash of the previous event. Change one old event and every hash after it stops matching. Running <span className="font-mono text-[15px]">npm run audit:tamper-test</span> does exactly that and shows the break.</p>
          </div>
          <div className="min-w-0"><AuditLog events={state.run.events} /></div>
        </div>
      </div>
    </section>
  )
}
