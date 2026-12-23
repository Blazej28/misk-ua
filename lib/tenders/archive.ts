import { hasTaxIdLength } from '@/lib/country/ua/ids'
/** Przetargi: archiwum ofert firmy (wynik, nasza cena, statystyki skuteczności i eksport CSV). */

export type TenderOutcome = 'won' | 'lost' | 'cancelled' | 'pending'

export const OUTCOME_LABEL: Record<TenderOutcome, string> = {
  won: 'Wygraliśmy',
  lost: 'Przegraliśmy',
  cancelled: 'Unieważniony',
  pending: 'Czeka na wynik',
}

const LEGAL = new Set(['sp', 'z', 'o', 'oo', 'spółka', 'spolka', 'sa', 's', 'a', 'j', 'k', 'ograniczoną', 'ograniczona', 'odpowiedzialnością', 'odpowiedzialnoscia', 'akcyjna', 'jawna', 'komandytowa', 'cywilna', 'sc'])
/** Nazwa bez form prawnych i znaków (np. „WM-TECH Sp. z o.o.” → „wm tech”). */
const norm = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w && !LEGAL.has(w))
    .join(' ')

/** Czy zwycięzca z ogłoszenia o wyniku to nasza firma (po NIP albo nazwie bez formy prawnej). */
export function isOurCompany(winner: string | null | undefined, company: { name?: string | null; nip?: string | null }): boolean {
  if (!winner) return false
  const nip = (company.nip ?? '').replace(/\D/g, '')
  if (hasTaxIdLength(nip) && winner.replace(/\D/g, '').includes(nip)) return true
  const core = norm(company.name ?? '')
  if (core.length < 4) return false
  return ` ${norm(winner)} `.includes(` ${core} `)
}

/** Wynik przetargu dla firmy: zapisany ręcznie albo odczytany z ogłoszenia o wyniku. */
export function tenderOutcome(
  saved: string | null | undefined,
  tender: { result_status: string | null; result_winner: string | null },
  company: { name?: string | null; nip?: string | null },
): { outcome: TenderOutcome; auto: boolean } {
  if (saved === 'won' || saved === 'lost' || saved === 'cancelled') return { outcome: saved, auto: false }
  if (/uniewa/i.test(tender.result_status ?? '')) return { outcome: 'cancelled', auto: true }
  if (tender.result_winner) return { outcome: isOurCompany(tender.result_winner, company) ? 'won' : 'lost', auto: true }
  return { outcome: 'pending', auto: true }
}

/** Złożona oferta trafia do archiwum po terminie składania, po wyniku albo gdy firma wpisała wynik ręcznie. */
export function isArchived(
  tender: { deadline_at: string | null; result_winner: string | null; result_status: string | null },
  savedOutcome: string | null | undefined,
  now = Date.now(),
): boolean {
  if (savedOutcome) return true
  if (tender.result_winner || tender.result_status) return true
  return !!tender.deadline_at && new Date(tender.deadline_at).getTime() < now
}

export interface ArchiveRow {
  outcome: TenderOutcome
  our_price: number | null
  winner_price: number | null
}

export interface ArchiveStats {
  total: number
  won: number
  lost: number
  cancelled: number
  pending: number
  /** Skuteczność: wygrane / (wygrane + przegrane), w %. */
  win_rate: number | null
  our_total: number
  won_total: number
  /** Średnio o ile % nasza cena była wyższa (+) albo niższa (−) od zwycięskiej w przegranych. */
  avg_diff_lost: number | null
}

/** Różnica naszej ceny do zwycięskiej w % (dodatnia = byliśmy drożsi). */
export function priceDiff(our: number | null | undefined, winner: number | null | undefined): number | null {
  if (!our || !winner) return null
  return Math.round(((our - winner) / winner) * 1000) / 10
}

export function archiveStats(rows: ArchiveRow[]): ArchiveStats {
  const count = (o: TenderOutcome) => rows.filter(r => r.outcome === o).length
  const won = count('won')
  const lost = count('lost')
  const diffs = rows.filter(r => r.outcome === 'lost').map(r => priceDiff(r.our_price, r.winner_price)).filter((d): d is number => d != null)
  const sum = (xs: (number | null)[]) => Math.round(xs.reduce<number>((a, b) => a + (b ?? 0), 0) * 100) / 100
  return {
    total: rows.length,
    won,
    lost,
    cancelled: count('cancelled'),
    pending: count('pending'),
    win_rate: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null,
    our_total: sum(rows.map(r => r.our_price)),
    won_total: sum(rows.filter(r => r.outcome === 'won').map(r => r.our_price)),
    avg_diff_lost: diffs.length ? Math.round((diffs.reduce((a, b) => a + b, 0) / diffs.length) * 10) / 10 : null,
  }
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** CSV (średnik, przecinek dziesiętny – otwiera się wprost w polskim Excelu). */
export function toCsv(header: string[], rows: unknown[][]): string {
  return '﻿' + [header, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n')
}
