import { Tag } from './Tag'
import { REAL_VS_SIM } from '../lib/facts'

export function RealSimTable({ compact = false }: { compact?: boolean }) {
  return (
    <div className="card overflow-hidden">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">What is real on testnet and what is simulated</caption>
        <thead className="hidden bg-alt md:table-header-group">
          <tr>
            <th scope="col" className="px-6 py-3 text-[14px] font-medium text-ink-2">Integration</th>
            <th scope="col" className="px-6 py-3 text-[14px] font-medium text-ink-2">Status</th>
            {!compact && <th scope="col" className="px-6 py-3 text-[14px] font-medium text-ink-2">Detail</th>}
          </tr>
        </thead>
        <tbody>
          {REAL_VS_SIM.map(r => (
            <tr key={r.what} className={`block border-t border-hairline first:border-t-0 md:table-row md:first:border-t ${compact ? 'px-5 py-2.5 md:p-0' : 'px-5 py-4 md:p-0'}`}>
              <th scope="row" className={`block font-medium md:table-cell md:align-top ${compact ? 'text-[16px] md:px-5 md:py-2.5' : 'text-[16px] md:px-6 md:py-4'}`}>{r.what}</th>
              <td className={`mt-2 block md:mt-0 md:table-cell md:align-top ${compact ? 'md:px-5 md:py-2.5' : 'md:px-6 md:py-4'}`}><Tag kind={r.status} /></td>
              {!compact && <td className="mt-2 block text-[15px] text-ink-2 md:mt-0 md:table-cell md:px-6 md:py-4 md:align-top">{r.note}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
