import { lazy, Suspense, useEffect, useState } from 'react'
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

// The WebGL effect only runs on wide screens, once the page is idle. Small screens and reduced motion get static lines.
function useDeferredWide(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!window.matchMedia('(min-width: 1024px)').matches) return
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
    let id = 0
    const start = () => setOn(true)
    if (w.requestIdleCallback) id = w.requestIdleCallback(start, { timeout: 2500 })
    else id = window.setTimeout(start, 1200)
    return () => {
      const c = (window as Window & { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback
      if (c) c(id)
      clearTimeout(id)
    }
  }, [])
  return on
}

export function HeroBackground() {
  const reduced = usePrefersReducedMotion()
  const wide = useDeferredWide()
  return (
    <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden" aria-hidden="true">
      {reduced || !wide ? <StaticLines /> : (
        <Suspense fallback={<StaticLines />}>
          <Threads className="absolute inset-0" color="#2A5BF0" opacity={0.14} amplitude={1.2} distance={0.3} lineCount={40} speed={0.25} brightness={1} enableMouseInteraction={false} />
        </Suspense>
      )}
      <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-white/0 to-white" />
    </div>
  )
}
