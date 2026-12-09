import { useEffect, useRef, type CSSProperties } from 'react'
import AnimatedList from '../vendor/reactbits/AnimatedList'
import type { AuditEvent } from '../lib/run'

const flat = {
  '--al-frame': '#FFFFFF',
  '--al-frame-shadow': 'none',
  '--al-frame-edge': '#D0D5DD',
  '--al-frame-highlight': 'transparent',
  '--al-tile': '#FFFFFF',
  '--al-tile-shadow': 'none',
  '--al-tile-edge': '#E4E7EC',
  '--al-tile-highlight': 'transparent',
  '--al-ink': '#101828',
  '--al-muted': '#475467',
  '--al-hover': 'none',
  '--al-active': 'none',
} as CSSProperties

export function AuditLog({ events }: { events: AuditEvent[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector('[role=listbox]')?.setAttribute('aria-label', `Audit events, ${events.length} in total`)
  }, [events.length])
  return (
    <div ref={ref} aria-label={`Audit log, ${events.length} events`} role="region">
      <AnimatedList
        items={events.map(e => ({ id: e.eventId, title: e.type, meta: e.hash.slice(0, 12) }))}
        theme="light"
        accentColor="#2A5BF0"
        width="100%"
        maxHeight={420}
        radius={12}
        gap={6}
        animateOnce
        animation="fade"
        showGradients={false}
        selectOnHover={false}
        enableArrowNavigation={false}
        style={{ ...flat, borderRadius: 16 }}
        renderItem={(_item, i) => {
          const e = events[i]
          return (
            <span className="flex w-full min-w-0 items-center justify-between gap-4 px-1">
              <span className="flex min-w-0 items-baseline gap-3">
                <span className="font-mono text-[12px] text-ink-2">{String(i + 1).padStart(2, '0')}</span>
                <span className="truncate font-mono text-[14px] text-ink">{e.type}</span>
              </span>
              <span className="shrink-0 font-mono text-[12px] text-ink-2" title={e.hash}>{e.hash.slice(0, 12)}</span>
            </span>
          )
        }}
      />
    </div>
  )
}
