'use client'

import type { ReactNode } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Info, Minus, ShieldCheck } from 'lucide-react'
import type { Signal } from '@/lib/investor/core'
import { noFormula } from '@/lib/security/csv-safe'
import { INV_CURRENCY, INV_LOCALE, INV_T, SIGNAL_TEXT } from '@/lib/investor/texts'

/**
 * Panel inwestora – wspólne klocki wyglądu (identyczne w 3 repo).
 * Zasada: każdy kafelek i sekcja ma STAŁĄ wysokość (także w czasie ładowania), więc nic nie skacze.
 */

/** Kolory serii (sprawdzone walidatorem palety na tle #0b0b1a: kontrast, daltonizm). */
export const C = { revenue: '#0ea5c6', costs: '#e0468a', result: '#8b5cf6' } as const

const nf0 = new Intl.NumberFormat(INV_LOCALE, { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat(INV_LOCALE, { maximumFractionDigits: 1 })

export const money = (n: number | null | undefined) =>
  n == null ? INV_T.none : `${nf0.format(Math.round(n))} ${INV_CURRENCY}`
export const pct = (n: number | null | undefined) => (n == null ? INV_T.none : `${nf1.format(n)}%`)
/** Krótko dla dużych liczb na osiach: 12 tys. / 1,2 mln wg języka wersji. */
export const compact = (n: number) =>
  new Intl.NumberFormat(INV_LOCALE, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
export const monthShort = (ym: string) =>
  new Intl.DateTimeFormat(INV_LOCALE, { month: 'short', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`))
export const dateShort = (d: string | null | undefined) =>
  d
    ? new Intl.DateTimeFormat(INV_LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(`${d.slice(0, 10)}T00:00:00Z`),
      )
    : INV_T.none

/** Szklany panel z poświatą; wysokość podaje rodzic klasą (np. h-[360px]). */
export function Glass({
  className = '',
  children,
  glow = 'violet',
}: {
  className?: string
  children: ReactNode
  glow?: 'violet' | 'cyan' | 'pink'
}) {
  const g = glow === 'cyan' ? 'from-cyan-400/25' : glow === 'pink' ? 'from-pink-500/25' : 'from-violet-500/25'
  return (
    <div
      className={`relative overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04] shadow-[0_0_40px_-12px_rgba(139,92,246,0.45)] backdrop-blur-xl ${className}`}
    >
      <div
        aria-hidden
        className={`pointer-events-none absolute -top-24 -right-24 h-48 w-48 rounded-full bg-gradient-to-br ${g} to-transparent blur-2xl`}
      />
      <div className="relative h-full">{children}</div>
    </div>
  )
}

export function SectionTitle({ title, hint, right }: { title: string; hint?: string; right?: ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold uppercase tracking-[0.2em] text-white/80">{title}</h2>
        {hint && (
          <p className="line-clamp-1 text-xs text-white/55" title={hint}>
            {hint}
          </p>
        )}
      </div>
      {right}
    </div>
  )
}

export function Trend({ value, label }: { value: number | null; label?: string }) {
  if (value == null)
    return <span className="inline-flex h-5 items-center text-xs text-white/55">{INV_T.noCompare}</span>
  const up = value > 0.05
  const down = value < -0.05
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus
  return (
    <span
      className={`inline-flex h-5 items-center gap-1 text-xs font-medium ${up ? 'text-emerald-300' : down ? 'text-rose-300' : 'text-white/60'}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {pct(value)}
      {label && <span className="font-normal text-white/55">{label}</span>}
    </span>
  )
}

/** Kafelek z dużą liczbą (stała wysokość). */
export function Kpi({
  label,
  value,
  sub,
  tone = 'default',
  loading,
}: {
  label: string
  value: string
  sub?: ReactNode
  tone?: 'default' | 'good' | 'bad'
  loading?: boolean
}) {
  const color =
    tone === 'good'
      ? 'from-emerald-200 to-cyan-200'
      : tone === 'bad'
        ? 'from-rose-200 to-pink-300'
        : 'from-white to-violet-200'
  return (
    <Glass className="h-[132px] p-5">
      <div className="flex h-full flex-col justify-between">
        <span className="text-[11px] font-medium uppercase tracking-[0.22em] text-white/50">{label}</span>
        {loading ? (
          <span className="block h-9 w-40 animate-pulse rounded-lg bg-white/10" />
        ) : (
          <span
            className={`truncate bg-gradient-to-r ${color} bg-clip-text font-mono text-3xl font-semibold tabular-nums text-transparent`}
            title={value}
          >
            {value}
          </span>
        )}
        <span className="h-5 truncate text-xs text-white/50">{loading ? '' : sub}</span>
      </div>
    </Glass>
  )
}

/** Mała linia trendu (bez osi), stały rozmiar. */
export function Sparkline({
  values,
  color = C.revenue,
  width = 220,
  height = 48,
}: {
  values: number[]
  color?: string
  width?: number
  height?: number
}) {
  if (!values.length) return <svg width={width} height={height} aria-hidden />
  const min = Math.min(0, ...values)
  const max = Math.max(1, ...values)
  const x = (i: number) => (values.length === 1 ? width / 2 : (i / (values.length - 1)) * (width - 4) + 2)
  const y = (v: number) => height - 4 - ((v - min) / (max - min || 1)) * (height - 8)
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const id = `sp-${color.slice(1)}`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.45} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${d} L${x(values.length - 1)},${height} L${x(0)},${height} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle
        cx={x(values.length - 1)}
        cy={y(values[values.length - 1])}
        r={4}
        fill={color}
        stroke="#0b0b1a"
        strokeWidth={2}
      />
    </svg>
  )
}

/** Pierścień (np. marża, wykorzystanie budżetu): 0–100, stały rozmiar. */
export function Ring({
  value,
  size = 120,
  color = C.result,
  label,
}: {
  value: number | null
  size?: number
  color?: string
  label: string
}) {
  const r = size / 2 - 8
  const len = 2 * Math.PI * r
  const v = value == null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={8} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * len} ${len}`}
          style={{ filter: `drop-shadow(0 0 8px ${color})` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-xl font-semibold tabular-nums text-white">
          {value == null ? INV_T.none : pct(value)}
        </span>
        <span className="px-2 text-[10px] uppercase tracking-widest text-white/55">{label}</span>
      </div>
    </div>
  )
}

/** Pasek postępu o stałej wysokości. */
export function Bar({
  value,
  color = C.revenue,
  over = false,
}: {
  value: number | null
  color?: string
  over?: boolean
}) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      <div
        className="h-full rounded-full"
        style={{
          width: `${v}%`,
          background: over ? '#f43f5e' : color,
          boxShadow: `0 0 10px ${over ? '#f43f5e' : color}`,
        }}
      />
    </div>
  )
}

/** Tło całego panelu: mgławice, siatka i powolna orbita (ruch tylko gdy system na to pozwala). */
export function Cosmos() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[#05050f]" />
      <div className="absolute -top-40 -left-40 h-[640px] w-[640px] rounded-full bg-violet-700/30 blur-[140px]" />
      <div className="absolute top-1/3 -right-48 h-[560px] w-[560px] rounded-full bg-cyan-500/20 blur-[140px]" />
      <div className="absolute -bottom-56 left-1/4 h-[520px] w-[520px] rounded-full bg-pink-600/20 blur-[150px]" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage: 'radial-gradient(ellipse at 50% 20%, black 30%, transparent 75%)',
        }}
      />
      <div className="absolute left-1/2 top-[-380px] h-[760px] w-[760px] -translate-x-1/2 rounded-full border border-white/[0.06] motion-safe:animate-[spin_120s_linear_infinite]">
        <div className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-300 shadow-[0_0_24px_6px_rgba(34,211,238,0.6)]" />
      </div>
      <div className="absolute left-1/2 top-[-260px] h-[520px] w-[520px] -translate-x-1/2 rounded-full border border-violet-300/[0.07] motion-safe:animate-[spin_80s_linear_infinite_reverse]">
        <div className="absolute bottom-0 left-1/2 h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-pink-300 shadow-[0_0_18px_5px_rgba(244,114,182,0.55)]" />
      </div>
    </div>
  )
}

/** Lista sygnałów „Na co uważać” (stała wysokość wiersza; kolor wg wagi). */
export function SignalList({
  items,
  empty,
}: {
  items: { key: string; level: Signal['level']; text: string; who?: string }[]
  empty: string
}) {
  if (!items.length)
    return (
      <div className="flex h-10 items-center gap-2 rounded-2xl border border-emerald-300/25 bg-emerald-300/10 px-3 text-sm text-emerald-100">
        <ShieldCheck className="h-4 w-4 shrink-0" /> <span className="truncate">{empty}</span>
      </div>
    )
  return (
    <ul className="space-y-1.5">
      {items.map(s => (
        <li
          key={s.key}
          className={`flex min-h-10 items-center gap-2 rounded-2xl border px-3 py-1.5 text-sm ${
            s.level === 'danger'
              ? 'border-rose-300/35 bg-rose-500/10 text-rose-100'
              : s.level === 'warn'
                ? 'border-amber-300/30 bg-amber-300/10 text-amber-100'
                : 'border-cyan-300/25 bg-cyan-300/10 text-cyan-100'
          }`}
        >
          {s.level === 'info' ? (
            <Info className="h-4 w-4 shrink-0" aria-hidden />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          )}
          <span className="min-w-0">
            {s.who && <span className="font-semibold">{s.who}: </span>}
            {s.text}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Tekst sygnału w języku wersji. */
export const signalText = (s: Signal) => SIGNAL_TEXT[s.code](s, { money, date: dateShort })

/** Pobranie pliku CSV w przeglądarce (bez serwera). */
export function downloadCsv(name: string, rows: unknown[][]) {
  // Liczby bez zmian (przecinek dziesiętny), tekst z ochroną przed formułami arkusza (noFormula)
  const cell = (v: unknown) => {
    const t = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : noFormula(String(v))
    return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const csv = '\uFEFF' + rows.map(r => r.map(cell).join(';')).join('\r\n') + '\r\n'
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
