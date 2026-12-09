import ButtonCopy from '../vendor/smoothui/button-copy'

export function CodeLine({ cmd }: { cmd: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[12px] border border-hairline bg-white py-1.5 pl-4 pr-1.5">
      <code className="min-w-0 overflow-x-auto whitespace-nowrap font-mono text-[14px] text-ink">{cmd}</code>
      <ButtonCopy loadingDuration={0} duration={1600} onCopy={() => navigator.clipboard.writeText(cmd)} />
    </div>
  )
}

export function Output({ text, label }: { text: string, label: string }) {
  return (
    <figure className="mt-3">
      <figcaption className="mb-1.5 text-[13px] text-ink-2">{label}</figcaption>
      <pre className="max-h-[360px] overflow-auto rounded-[12px] border border-hairline bg-alt p-4 font-mono text-[12.5px] leading-[1.6] text-ink" tabIndex={0}>{text}</pre>
    </figure>
  )
}
