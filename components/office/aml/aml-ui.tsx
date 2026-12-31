'use client'

import { Badge } from '@/components/ui/badge'
import type { CardStatus, RiskLevel } from '@/lib/aml/core'
import { AML_COUNTRY, AML_T } from '@/lib/aml/texts'

export async function amlApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.success === false) throw new Error(json.error || AML_T.errors.load)
  return json as T
}

export const fmtDay = (d: string | null | undefined) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString(AML_COUNTRY.locale) : '—'

export const money = (n: number, currency: string = AML_COUNTRY.homeCurrency) =>
  new Intl.NumberFormat(AML_COUNTRY.locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n)

const RISK_CLASS: Record<RiskLevel, string> = {
  low: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  standard: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  high: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300',
}

export function RiskBadge({ level }: { level: RiskLevel | null }) {
  if (!level) return <span className="text-muted-foreground">—</span>
  return (
    <Badge variant="outline" className={RISK_CLASS[level]}>
      {AML_T.risk[level]}
    </Badge>
  )
}

const STATUS_CLASS: Record<CardStatus, string> = {
  missing: 'border-red-500/40 text-red-700 dark:text-red-300',
  incomplete: 'border-amber-500/40 text-amber-700 dark:text-amber-300',
  ok: 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
  due_soon: 'border-amber-500/40 text-amber-700 dark:text-amber-300',
  overdue: 'border-red-500/40 text-red-700 dark:text-red-300',
  ended: 'text-muted-foreground',
}

export function StatusBadge({ status }: { status: CardStatus }) {
  return (
    <Badge variant="outline" className={STATUS_CLASS[status]}>
      {AML_T.status[status]}
    </Badge>
  )
}
