import { lazy, Suspense } from 'react'
import { usePrefersReducedMotion } from '../lib/motion'

const Threads = lazy(() => import('../vendor/reactbits/Threads'))

function StaticLines() {
  const paths = Array.from({ length: 14 }, (_, i) => {
    const y = 120 + i * 22
    return `M-20 ${y} C 300 ${y - 90}, 700 ${y + 110}, 1240 ${y - 30}`
  })
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {paths.map((d, i) => <path key={i} d={d} fill="none" stroke="#2A5BF0" strokeOpacity={0.1} strokeWidth={1} />)}
    </svg>
  )
}

export function HeroBackground() {
  const reduced = usePrefersReducedMotion()
  return (
    <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden" aria-hidden="true">
      {reduced ? <StaticLines /> : (
        <Suspense fallback={<StaticLines />}>
          <Threads className="absolute inset-0" color="#2A5BF0" opacity={0.14} amplitude={1.2} distance={0.3} lineCount={40} speed={0.25} brightness={1} enableMouseInteraction={false} />
        </Suspense>
      )}
      <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-white/0 to-white" />
    </div>
  )
}
