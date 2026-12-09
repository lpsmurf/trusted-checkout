import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { Hero } from '../sections/Hero'
import { Flow } from '../sections/Flow'
import { Problem } from '../sections/Problem'
import { Audience } from '../sections/Audience'
import { ProofStrip } from '../sections/ProofStrip'
import { HowItWorks } from '../sections/HowItWorks'
import { RealVsSim } from '../sections/RealVsSim'
import { Payouts } from '../sections/Payouts'
import { PathToProduction } from '../sections/PathToProduction'
import { JudgeLinks } from '../sections/JudgeLinks'
import { useRun } from '../lib/run'

export default function Landing() {
  const state = useRun()
  const loc = useLocation()
  useEffect(() => {
    if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView()
  }, [loc.hash])
  return (
    <>
      <Hero state={state} />
      <Flow state={state} />
      <Problem />
      <Audience />
      <ProofStrip run={state.run} />
      <HowItWorks />
      <RealVsSim />
      <Payouts />
      <PathToProduction />
      <JudgeLinks />
    </>
  )
}
