/**
 * MiSKa: „sprawdź kontrahenta X / czy jest wiarygodny”. Czyste funkcje (bez bazy i sieci) – identyczne w PL, SK i UA.
 * Raport = rejestry publiczne kraju (contractor-check-country.ts) + to, jak kontrahent płaci TEJ firmie (faktury sprzedaży).
 * Teksty dla modelu po polsku (jak reszta instrukcji); MiSKa odpowiada w języku wersji.
 */

import { round2 } from '@/lib/utils'

export type FindingLevel = 'ok' | 'info' | 'warn' | 'risk' | 'manual'

export interface Finding {
  /** Nazwa rejestru / źródła */
  source: string
  /** Oficjalny link do sprawdzenia przez człowieka */
  url: string
  level: FindingLevel
  text: string
}

export interface PayRow {
  gross: number
  paid: number
  currency: string
  status: string
  payment: string | null
  due: string | null
  paidAt: string | null
}

export interface PayHistory {
  invoices: number
  paid: number
  paidLate: number
  avgLateDays: number | null
  overdue: number
  overdueAmount: Record<string, number>
  oldestOverdueDays: number
}

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86400000)

/** Jak kontrahent płaci faktury tej firmy (wystawione, bez anulowanych i szkiców). */
export function paymentHistory(rows: PayRow[], today: string): PayHistory {
  const issued = rows.filter(r => r.status === 'issued')
  const h: PayHistory = {
    invoices: issued.length,
    paid: 0,
    paidLate: 0,
    avgLateDays: null,
    overdue: 0,
    overdueAmount: {},
    oldestOverdueDays: 0,
  }
  const lates: number[] = []
  for (const r of issued) {
    if (r.payment === 'paid') {
      h.paid++
      if (r.due && r.paidAt) {
        const late = Math.max(0, days(r.due, r.paidAt))
        lates.push(late)
        if (late > 0) h.paidLate++
      }
      continue
    }
    const left = round2(r.gross - (r.paid || 0))
    if (left <= 0.009 || !r.due || r.due >= today) continue
    h.overdue++
    h.overdueAmount[r.currency || ''] = round2((h.overdueAmount[r.currency || ''] ?? 0) + left)
    h.oldestOverdueDays = Math.max(h.oldestOverdueDays, days(r.due, today))
  }
  if (lates.length) h.avgLateDays = Math.round((lates.reduce((s, x) => s + x, 0) / lates.length) * 10) / 10
  return h
}

/** Ocena z płatności u nas: ryzyko przy długich zaległościach, uwaga przy spóźnieniach. */
export function paymentFinding(h: PayHistory, own: { url: string }): Finding {
  const source = 'Płatności u Ciebie (MiSK)'
  if (!h.invoices)
    return {
      source,
      url: own.url,
      level: 'info',
      text: 'Ta firma nie wystawiała mu faktur sprzedaży w MiSK – brak historii płatności.',
    }
  const sums = Object.entries(h.overdueAmount)
    .map(([c, v]) => `${v.toFixed(2)} ${c}`.trim())
    .join(' + ')
  const base = `${h.invoices} faktur, zapłacone ${h.paid}${h.avgLateDays != null ? `, średnio ${h.avgLateDays} dni po terminie` : ''}`
  if (h.overdue) {
    const level: FindingLevel = h.oldestOverdueDays >= 30 ? 'risk' : 'warn'
    return {
      source,
      url: own.url,
      level,
      text: `${base}. PO TERMINIE: ${h.overdue} faktur na ${sums}, najstarsza ${h.oldestOverdueDays} dni.`,
    }
  }
  const late = h.avgLateDays != null && h.avgLateDays > 7
  return {
    source,
    url: own.url,
    level: late ? 'warn' : 'ok',
    text: `${base}. Nic nie zalega.${late ? ' Zwykle płaci z opóźnieniem.' : ''}`,
  }
}

const MARK: Record<FindingLevel, string> = { ok: '✅', info: 'ℹ️', warn: '⚠️', risk: '❌', manual: '🔎' }

/** Ogólna ocena: najgorszy wynik z automatycznych sprawdzeń. */
export function overall(findings: Finding[]): 'ryzyko' | 'uwaga' | 'bez zastrzeżeń' | 'brak danych' {
  const auto = findings.filter(f => f.level !== 'manual')
  if (auto.some(f => f.level === 'risk')) return 'ryzyko'
  if (auto.some(f => f.level === 'warn')) return 'uwaga'
  if (auto.some(f => f.level === 'ok')) return 'bez zastrzeżeń'
  return 'brak danych'
}

export function reportText(o: {
  name: string
  idLabel: string
  id: string | null
  findings: Finding[]
  checkedAt: string
}): string {
  const auto = o.findings.filter(f => f.level !== 'manual')
  const manual = o.findings.filter(f => f.level === 'manual')
  return [
    `Kontrahent: ${o.name}${o.id ? `, ${o.idLabel} ${o.id}` : ''}. Sprawdzono ${o.checkedAt}. OCENA: ${overall(o.findings).toUpperCase()}.`,
    ...auto.map(f => `${MARK[f.level]} ${f.source}: ${f.text} (źródło: ${f.url})`),
    manual.length ? 'Nie sprawdzone automatycznie (podaj link, osoba sprawdzi sama):' : '',
    ...manual.map(f => `${MARK.manual} ${f.source}: ${f.text} (${f.url})`),
    'Odpowiedz krótko: ocena jednym zdaniem, potem punkty z linkami do źródeł. Nie pisz, że sprawdziłaś rejestry z listy „nie sprawdzone automatycznie”. ' +
      'To informacja z rejestrów publicznych, nie gwarancja wypłacalności.',
  ]
    .filter(Boolean)
    .join('\n')
}
