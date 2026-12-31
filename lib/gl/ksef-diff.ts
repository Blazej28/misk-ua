import { isHomeCurrency } from '@/lib/invoicing/home-currency'
import { synthetic } from './chart'
import type { GlEntryInput, GlLineInput } from './auto'
import { round2 } from '@/lib/utils'

/**
 * Raport różnic KSeF ↔ księgi (pełna księgowość).
 * Porównuje dowód z dziennika z tym, co wynika z faktury (propozycja dekretu z KSeF albo z faktury wystawionej
 * w aplikacji): kwotę rozrachunku (201 / 202 = brutto w PLN), VAT (222 / 221) i część netto. Sprawdza też braki:
 * faktura bez dowodu, faktura walutowa bez kursu, faktura z KSeF, w której netto + VAT ≠ brutto.
 * Konta kosztów i przychodów wybrane ręcznie przez księgową nie są różnicą: liczą się kwoty.
 */

export type DiffKind = 'missing' | 'amount' | 'rounding' | 'currency' | 'ksef_rounding'

export const DIFF_LABELS: Record<DiffKind, string> = {
  missing: 'Brak dowodu w księgach',
  amount: 'Inna kwota',
  rounding: 'Zaokrąglenie',
  currency: 'Waluta bez kursu',
  ksef_rounding: 'Zaokrąglenie w fakturze',
}

export interface BookedEntry {
  id: string
  status: 'buffer' | 'posted'
  source_key: string
  doc_number: string
  lines: GlLineInput[]
}

export interface KsefDocInfo {
  source_key: string
  currency?: string | null
  exchange_rate?: number | null
  net?: number | null
  vat?: number | null
  gross?: number | null
}

export interface DiffRow {
  source_key: string
  kind: DiffKind
  doc_number: string
  doc_date: string
  counterparty: string | null
  /** wg faktury (PLN) */
  expected: { gross: number; vat: number }
  /** w księgach (PLN); null gdy brak dowodu */
  booked: { gross: number; vat: number } | null
  diff: number
  entry_id: string | null
  entry_status: 'buffer' | 'posted' | null
  /** co zrobi „Popraw” */
  fix: string | null
  currency?: string | null
}
const r2 = (n: number) => Math.round(n * 100) / 100

/** Tolerancja zaokrągleń: do 5 groszy na fakturze. */
export const ROUNDING_TOLERANCE = 0.05

const settlementAccount = (sourceKey: string) => (sourceKey.startsWith('ksefz:') ? '202' : '201')
const vatAccount = (sourceKey: string) => (sourceKey.startsWith('ksefz:') ? '221' : '222')
const isPurchase = (sourceKey: string) => sourceKey.startsWith('ksefz:')

/** Saldo kont syntetycznych po stronie właściwej dla dokumentu (sprzedaż: 201 Wn, 222 Ma; zakup: 202 Ma, 221 Wn). */
export function amountsOf(sourceKey: string, lines: GlLineInput[]): { gross: number; vat: number } {
  const purchase = isPurchase(sourceKey)
  const sum = (acc: string, side: 'Wn' | 'Ma') =>
    lines
      .filter(l => synthetic(l.account_number) === acc)
      .reduce((s, l) => s + (l.side === side ? l.amount : -l.amount), 0)
  return {
    gross: r2(sum(settlementAccount(sourceKey), purchase ? 'Ma' : 'Wn')),
    vat: r2(sum(vatAccount(sourceKey), purchase ? 'Wn' : 'Ma')),
  }
}

export function compareKsefBooks(
  proposals: GlEntryInput[],
  booked: BookedEntry[],
  docs: KsefDocInfo[] = [],
): DiffRow[] {
  const byKey = new Map(booked.map(b => [b.source_key, b]))
  const info = new Map(docs.map(d => [d.source_key, d]))
  const out: DiffRow[] = []
  for (const p of proposals) {
    const key = p.source_key
    if (!key || !/^(sale|ksefs|ksefz):/.test(key)) continue
    const expected = amountsOf(key, p.lines)
    const b = byKey.get(key)
    const d = info.get(key)
    const base = {
      source_key: key,
      doc_number: p.doc_number,
      doc_date: p.doc_date,
      counterparty: p.counterparty_name ?? null,
      expected,
      currency: d?.currency ?? null,
    }
    if (d && !isHomeCurrency(d.currency) && !d.exchange_rate) {
      out.push({
        ...base,
        kind: 'currency',
        booked: b ? amountsOf(key, b.lines) : null,
        diff: 0,
        entry_id: b?.id ?? null,
        entry_status: b?.status ?? null,
        fix: 'Завантажить курс НБУ і перерахує проводку в гривні',
      })
      continue
    }
    if (d && d.net != null && d.vat != null && d.gross != null && isHomeCurrency(d.currency)) {
      const delta = r2(Number(d.gross) - Number(d.net) - Number(d.vat))
      if (delta !== 0 && Math.abs(delta) <= ROUNDING_TOLERANCE)
        out.push({
          ...base,
          kind: 'ksef_rounding',
          booked: b ? amountsOf(key, b.lines) : null,
          diff: delta,
          entry_id: b?.id ?? null,
          entry_status: b?.status ?? null,
          fix: null,
        })
    }
    if (!b) {
      out.push({
        ...base,
        kind: 'missing',
        booked: null,
        diff: expected.gross,
        entry_id: null,
        entry_status: null,
        fix: 'Doda dowód do bufora dziennika',
      })
      continue
    }
    const got = amountsOf(key, b.lines)
    const dGross = r2(expected.gross - got.gross)
    const dVat = r2(expected.vat - got.vat)
    if (!dGross && !dVat) continue
    const worst = Math.max(Math.abs(dGross), Math.abs(dVat))
    out.push({
      ...base,
      kind: worst <= ROUNDING_TOLERANCE ? 'rounding' : 'amount',
      booked: got,
      diff: dGross || dVat,
      entry_id: b.id,
      entry_status: b.status,
      fix: b.status === 'buffer' ? 'Poprawi kwoty dowodu w buforze' : 'Doda do bufora korektę PK na różnicę',
    })
  }
  const order: Record<DiffKind, number> = { missing: 0, amount: 1, currency: 2, rounding: 3, ksef_rounding: 4 }
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.doc_date.localeCompare(b.doc_date))
}

/** Konto przychodu albo kosztu użyte w dowodzie (największa kwota poza rozrachunkiem i VAT), żeby korekta trafiła tam, gdzie księgowa zaksięgowała. */
function mainAccount(sourceKey: string, lines: GlLineInput[]): string | null {
  const skip = new Set([settlementAccount(sourceKey), vatAccount(sourceKey)])
  const rest = lines.filter(l => !skip.has(synthetic(l.account_number))).sort((a, b) => b.amount - a.amount)
  return rest[0]?.account_number ?? null
}

function normalize(lines: GlLineInput[]): GlLineInput[] {
  return lines
    .map(l => ({ ...l, amount: r2(l.amount) }))
    .filter(l => l.amount !== 0)
    .map(l =>
      l.amount < 0 ? { ...l, amount: -l.amount, side: l.side === 'Wn' ? ('Ma' as const) : ('Wn' as const) } : l,
    )
}

/** Nowe zapisy dowodu w buforze: kwoty z faktury, konta przychodu/kosztu i rozrachunku jak u księgowej. */
export function fixedLines(proposal: GlEntryInput, entry: BookedEntry): GlLineInput[] {
  const key = proposal.source_key!
  const main = mainAccount(key, entry.lines)
  const pMain = mainAccount(key, proposal.lines)
  const settle = entry.lines.find(l => synthetic(l.account_number) === settlementAccount(key))?.account_number
  const vat = entry.lines.find(l => synthetic(l.account_number) === vatAccount(key))?.account_number
  return proposal.lines.map(l => {
    const syn = synthetic(l.account_number)
    if (settle && syn === settlementAccount(key)) return { ...l, account_number: settle }
    if (vat && syn === vatAccount(key)) return { ...l, account_number: vat }
    if (main && pMain && l.account_number === pMain) return { ...l, account_number: main }
    return l
  })
}

/** Dowód PK na różnicę między fakturą a zaksięgowanym dowodem (zaksięgowanego dowodu nie wolno zmienić). */
export function correctionEntry(proposal: GlEntryInput, entry: BookedEntry, date: string): GlEntryInput | null {
  const key = proposal.source_key!
  const exp = amountsOf(key, proposal.lines)
  const got = amountsOf(key, entry.lines)
  const dGross = r2(exp.gross - got.gross)
  const dVat = r2(exp.vat - got.vat)
  if (!dGross && !dVat) return null
  const purchase = isPurchase(key)
  const settle =
    entry.lines.find(l => synthetic(l.account_number) === settlementAccount(key))?.account_number ??
    settlementAccount(key)
  const vat = entry.lines.find(l => synthetic(l.account_number) === vatAccount(key))?.account_number ?? vatAccount(key)
  const main = mainAccount(key, entry.lines) ?? mainAccount(key, proposal.lines) ?? (purchase ? '402' : '700')
  const nip = proposal.counterparty_nip ?? null
  const name = proposal.counterparty_name ?? null
  const lines = normalize(
    purchase
      ? [
          { account_number: main, side: 'Wn', amount: dGross - dVat },
          { account_number: vat, side: 'Wn', amount: dVat },
          {
            account_number: settle,
            side: 'Ma',
            amount: dGross,
            counterparty_nip: nip,
            counterparty_name: name,
            settlement_doc: entry.doc_number,
          },
        ]
      : [
          {
            account_number: settle,
            side: 'Wn',
            amount: dGross,
            counterparty_nip: nip,
            counterparty_name: name,
            settlement_doc: entry.doc_number,
          },
          { account_number: main, side: 'Ma', amount: dGross - dVat },
          { account_number: vat, side: 'Ma', amount: dVat },
        ],
  )
  if (!lines.length) return null
  return {
    journal: 'PK',
    doc_number: `PK/KSeF/${entry.doc_number}`.slice(0, 200),
    doc_date: date,
    booking_date: date,
    description: `Korekta do faktury ${entry.doc_number}: kwoty wg KSeF`,
    counterparty_nip: nip,
    counterparty_name: name,
    source_key: `kor:${key}:${Date.now()}`,
    lines,
  }
}
