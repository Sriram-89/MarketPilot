import type { DataMode } from '../types'

export function ProvenanceBadge({ mode, compact = false }: { mode: DataMode; compact?: boolean }) {
  const styles: Record<string, string> = {
    LIVE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    DELAYED: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    HISTORICAL: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    DEMO: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    ERROR: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    UNAVAILABLE: 'bg-slate-500/15 text-slate-300 border-slate-500/35',
    UNKNOWN: 'bg-slate-500/15 text-slate-400 border-slate-600/35',
  }
  const dots: Record<string, string> = {
    LIVE: 'bg-emerald-400 animate-pulse',
    DELAYED: 'bg-amber-400',
    HISTORICAL: 'bg-violet-400',
    DEMO: 'bg-cyan-400',
    ERROR: 'bg-rose-400',
    UNAVAILABLE: 'bg-slate-400',
    UNKNOWN: 'bg-slate-500',
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-mono uppercase tracking-wider ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${styles[mode] || styles.UNKNOWN}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[mode] || dots.UNKNOWN}`} />
      {mode}
    </span>
  )
}

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, string> = {
    CRITICAL: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    HIGH: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    MEDIUM: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    LOW: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
    NONE: 'bg-slate-600/20 text-slate-400 border-slate-600/40',
  }
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${map[severity] || map.NONE}`}>
      {severity}
    </span>
  )
}

export function SentimentBadge({ sentiment }: { sentiment: string }) {
  const map: Record<string, string> = {
    POSITIVE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    NEGATIVE: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    NEUTRAL: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  }
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${map[sentiment] || map.NEUTRAL}`}>
      {sentiment}
    </span>
  )
}

export function formatINR(value: number | undefined | null, digits = 2): string {
  if (value === undefined || value === null || Number.isNaN(value)) return '—'
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return 'Never'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}
