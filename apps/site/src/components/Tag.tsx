type Kind = 'REAL' | 'SIMULATED' | 'REFUSED' | 'MIXED' | 'ALLOWED'

const styles: Record<Kind, string> = {
  REAL: 'text-real bg-real-bg border-real/20',
  ALLOWED: 'text-real bg-real-bg border-real/20',
  SIMULATED: 'text-sim bg-sim-bg border-sim/20',
  REFUSED: 'text-refused bg-refused-bg border-refused/20',
  MIXED: 'text-ink-2 bg-alt border-hairline',
}

const labels: Record<Kind, string> = {
  REAL: 'REAL',
  ALLOWED: 'ALLOWED',
  SIMULATED: 'SIMULATED',
  REFUSED: 'REFUSED',
  MIXED: 'REAL or SIMULATED',
}

export function Tag({ kind, children }: { kind: Kind, children?: string }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[12px] font-medium leading-5 ${styles[kind]}`}>
      {children ?? labels[kind]}
    </span>
  )
}
