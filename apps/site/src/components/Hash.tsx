import DecryptedText from '../vendor/reactbits/DecryptedText'
import { explorer } from '../lib/facts'

interface Props { hash: string, chars?: number, link?: boolean, className?: string }

export function Hash({ hash, chars = 16, link = true, className = '' }: Props) {
  const shown = hash.length > chars ? `${hash.slice(0, chars)}…` : hash
  const text = (
    <DecryptedText
      text={shown}
      animateOn="view"
      sequential
      revealDirection="start"
      speed={28}
      characters="0123456789abcdef"
      className="text-inherit"
      encryptedClassName="text-ink-2/60"
      aria-hidden="true"
    />
  )
  if (!link) return <span className={`font-mono text-[14px] ${className}`} title={hash}><span className="sr-only">{hash}</span>{text}</span>
  return (
    <a href={explorer(hash)} target="_blank" rel="noreferrer" className={`font-mono text-[14px] text-accent underline decoration-tint-border underline-offset-4 hover:decoration-accent ${className}`} title={`${hash} on CCDExplorer testnet`}>
      <span className="sr-only">Transaction {hash} on CCDExplorer testnet</span>
      {text}
    </a>
  )
}
