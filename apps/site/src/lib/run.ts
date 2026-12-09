import { useEffect, useState } from 'react'
import snapshot from '../data/run.json'

export const RUN_URL = 'https://trusted-checkout-store.vercel.app/dashboard/run.json'

export type Mode = 'REAL' | 'SIMULATED'

export interface Price { amount: number, asset: string, decimals: number }
export interface Quote { quoteId: string, productId: string, description: string, price: Price, payTo: string }
export interface Considered {
  sellerAgentId: string
  sellerName: string
  verification: { verified: boolean, mode: Mode, source: string }
  originalQuote: Quote
  finalQuote: Quote | null
  decision: { code: string, allowed?: boolean, reason?: string } | null
  rejected: boolean
  rejectionReason: string | null
}
export interface Integration { name: string, mode: Mode, evidence: string, verified?: boolean, link?: string }
export interface AuditEvent { eventId: string, type: string, timestamp: string, hash: string, prevHash: string }
export interface Anchor { mode: Mode, chainHead: string, txHash?: string, explorerUrl?: string, verifiedOnChain?: boolean }

export interface Run {
  runId: string
  generatedAt: string
  buyer: { agentId: string, badge: string, cardHash: string, verification: { verified: boolean, mode: Mode, source: string } }
  principal: { statement: string, mode: Mode }
  mandate: {
    id: string, asset: string, decimals: number, maxPerPurchase: number, totalBudget: number,
    allowedCategories: string[], requireVerifiedSeller: boolean, allowQuoteIncrease: boolean,
    humanApprovalAbove: number, expiresAt: string, revoked: boolean
  }
  mandateHash: string
  spentBefore: number
  remainingAfter: number
  route: { considered: Considered[], selected: Considered, selectionReason: string }
  settlement: { ok: boolean, mode: Mode, amount: Price, payTo: string, txHash?: string, explorerUrl?: string, verifiedOnChain?: boolean }
  delivery: { ok: boolean, mode: Mode, evidenceHash: string }
  passport: { eventChainHead: string, eventCount: number, policyVersion: string, finalState: string }
  events: AuditEvent[]
  chain: { ok: boolean, head: string, count: number }
  anchor: Anchor
  integrations: Integration[]
}

export type Source = 'live' | 'snapshot'
export interface RunState { run: Run, source: Source, loading: boolean }

const SNAPSHOT = snapshot as unknown as Run

function looksLikeRun(x: unknown): x is Run {
  const r = x as Run
  return !!r && typeof r.runId === 'string' && Array.isArray(r.events) && !!r.route && Array.isArray(r.route.considered) && !!r.settlement
}

let cache: Promise<RunState> | null = null

export function loadRun(timeoutMs = 4000): Promise<RunState> {
  if (cache) return cache
  cache = (async () => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(RUN_URL, { signal: ctrl.signal, cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data: unknown = await res.json()
      if (!looksLikeRun(data)) throw new Error('unexpected shape')
      return { run: data, source: 'live' as const, loading: false }
    } catch {
      return { run: SNAPSHOT, source: 'snapshot' as const, loading: false }
    } finally {
      clearTimeout(timer)
    }
  })()
  return cache
}

export function useRun(): RunState {
  const [state, setState] = useState<RunState>({ run: SNAPSHOT, source: 'snapshot', loading: true })
  useEffect(() => {
    let alive = true
    loadRun().then(s => { if (alive) setState(s) })
    return () => { alive = false }
  }, [])
  return state
}

export function ccd(units: number, decimals = 6): string {
  const v = units / 10 ** decimals
  return Number.isInteger(v) ? String(v) : v.toFixed(2)
}

export function shortHash(h: string, n = 12): string {
  return h.length > n ? `${h.slice(0, n)}…` : h
}

export function fmtDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function fmtDateTime(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`
}

export function sourceLabel(s: RunState): string {
  if (s.loading) return 'Loading the latest run'
  return s.source === 'live' ? 'Live from the testnet store' : `Snapshot from ${fmtDate(s.run.generatedAt)}`
}

export function seller(run: Run, name: string): Considered | undefined {
  return run.route.considered.find(c => c.sellerName === name)
}
