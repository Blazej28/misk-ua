/**
 * MiSKa: sumowanie faktur zakupowych (KSeF) wg dostawcy, okresu, kategorii i projektu.
 * Część bez zależności serwerowych (testowalna). Pobieranie danych: lib/si-msk/purchases.ts.
 */

import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'

/** Nazwa do porównań: małe litery, bez polskich znaków, bez spacji i interpunkcji („TOI TOI Sp. z o.o.” → „toitoispzoo”). */
export function normalizeName(s: string | null | undefined): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

const digits = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')

/** Czy sprzedawca pasuje do zapytania: fragment nazwy (bez wielkości liter, spacji, myślników) albo NIP. */
export function sellerMatches(query: string, name: string | null, nip: string | null): boolean {
  const q = normalizeName(query)
  if (!q) return true
  const qd = digits(query)
  if (qd.length >= 10 && qd.length === query.replace(/[\s-]/g, '').replace(/^PL/i, '').length) {
    return digits(nip).endsWith(qd.slice(-10))
  }
  return normalizeName(name).includes(q)
}

/** Identyfikatory pozycji słownika (kategorie, projekty), których nazwa zawiera fragment zapytania. */
export function idsByName(list: { id: string; name: string }[], query: string): string[] {
  const q = normalizeName(query)
  if (!q) return []
  const exact = list.filter(x => normalizeName(x.name) === q)
  if (exact.length) return exact.map(x => x.id)
  return list
    .filter(
      x =>
        normalizeName(x.name).includes(q) || (normalizeName(x.name).length >= 3 && q.includes(normalizeName(x.name))),
    )
    .map(x => x.id)
}

export interface PurchaseInvoice {
  id: string
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string
  net: number
  vat: number
  gross: number
  currency: string | null
  paid: boolean
  left: number
  category_id: string | null
  project_id: string | null
  /** Pozycje faktury podzielonej między kategorie/projekty (netto); brak = cała faktura w jednym miejscu. */
  lines?: { net: number; category_id: string | null; project_id: string | null }[]
}

export interface PurchaseFilter {
  seller?: string | null
  from: string
  to: string
  categoryIds?: string[] | null
  projectIds?: string[] | null
}

/** Część faktury (cała albo pozycje) pasująca do filtra kategorii i projektu. */
export interface PurchasePart {
  inv: PurchaseInvoice
  net: number
  vat: number
  gross: number
  left: number
  category_id: string | null
  project_id: string | null
}

export function selectPurchases(invoices: PurchaseInvoice[], f: PurchaseFilter): PurchasePart[] {
  const out: PurchasePart[] = []
  for (const inv of invoices) {
    if (!inv.issue_date || inv.issue_date < f.from || inv.issue_date > f.to) continue
    if (f.seller && !sellerMatches(f.seller, inv.seller_name, inv.seller_nip)) continue
    const parts = inv.lines?.length
      ? inv.lines.map(l => {
          const share = inv.net ? l.net / inv.net : 0
          return {
            net: l.net,
            vat: inv.vat * share,
            gross: inv.gross * share,
            left: inv.left * share,
            category_id: l.category_id,
            project_id: l.project_id,
          }
        })
      : [
          {
            net: inv.net,
            vat: inv.vat,
            gross: inv.gross,
            left: inv.left,
            category_id: inv.category_id,
            project_id: inv.project_id,
          },
        ]
    for (const p of parts) {
      if (f.categoryIds && !(p.category_id && f.categoryIds.includes(p.category_id))) continue
      if (f.projectIds && !(p.project_id && f.projectIds.includes(p.project_id))) continue
      out.push({ inv, ...p })
    }
  }
  return out
}

export function pln(n: number, cur = 'грн') {
  return `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`
}

function group(parts: PurchasePart[], key: (p: PurchasePart) => string) {
  const m = new Map<string, { net: number; gross: number; ids: Set<string> }>()
  for (const p of parts) {
    const k = key(p)
    const g = m.get(k) ?? { net: 0, gross: 0, ids: new Set<string>() }
    g.net += p.net
    g.gross += p.gross
    g.ids.add(p.inv.id)
    m.set(k, g)
  }
  return [...m.entries()].map(([k, g]) => ({ key: k, net: round2(g.net), gross: round2(g.gross), count: g.ids.size }))
}

/**
 * Wynik dla modelu: liczba faktur, netto/VAT/brutto, do zapłaty, pasujący dostawcy,
 * podział na miesiące, kategorie i projekty. Kwoty w PLN; faktury w walutach obcych osobno.
 */
export function describePurchases(
  parts: PurchasePart[],
  f: PurchaseFilter,
  names: { categories: Map<string, string>; projects: Map<string, string> },
  labels: { category?: string | null; project?: string | null } = {},
): string {
  const head = [
    `Zakres: faktury zakupowe (zakładka Zakupy: e-faktury i zatwierdzone ze zdjęć / paragonów / e-maili), data wystawienia ${f.from} – ${f.to}`,
    f.seller
      ? `Dostawca: pasujący do „${f.seller}” (fragment nazwy bez wielkości liter i spacji albo NIP)`
      : 'Dostawca: wszyscy',
    labels.category ? `Kategoria: ${labels.category}` : null,
    labels.project ? `Projekt: ${labels.project}` : null,
  ].filter(Boolean) as string[]
  if (!parts.length) return [...head, 'Wynik: brak faktur spełniających te warunki (0 faktur, 0,00 грн).'].join('\n')

  const pl = parts.filter(p => !p.inv.currency || p.inv.currency === 'UAH')
  const foreign = parts.filter(p => p.inv.currency && p.inv.currency !== 'UAH')
  const ids = new Set(pl.map(p => p.inv.id))
  const sum = (k: 'net' | 'vat' | 'gross' | 'left') => round2(pl.reduce((n, p) => n + p[k], 0))
  const split = parts.some(p => p.inv.lines?.length) && (f.categoryIds || f.projectIds)
  const lines = [
    ...head,
    `Wynik: ${ids.size} faktur, netto ${pln(sum('net'))}, VAT ${pln(sum('vat'))}, brutto ${pln(sum('gross'))}`,
    `Nieopłacone z tego: ${pln(sum('left'))} brutto`,
  ]
  if (split)
    lines.push(
      'Uwaga: część faktur jest podzielona na pozycje – liczona jest tylko część z wybranej kategorii/projektu (VAT i brutto proporcjonalnie).',
    )
  if (foreign.length) {
    const byCur = group(foreign, p => p.inv.currency!)
    lines.push(
      `Poza tym faktury w walutach obcych (nie wliczone wyżej): ${byCur.map(c => `${c.count} szt. ${c.key}, netto ${pln(c.net, c.key)}, brutto ${pln(c.gross, c.key)}`).join('; ')}`,
    )
  }

  const sellers = group(
    pl,
    p => `${p.inv.seller_name ?? 'bez nazwy'}${p.inv.seller_nip ? ` (NIP ${p.inv.seller_nip})` : ''}`,
  ).sort((a, b) => b.net - a.net)
  lines.push('', f.seller ? 'Pasujący dostawcy:' : 'Najwięksi dostawcy (netto):')
  for (const s of sellers.slice(0, f.seller ? 10 : 15))
    lines.push(`- ${s.key}: ${s.count} faktur, netto ${pln(s.net)}, brutto ${pln(s.gross)}`)
  if (sellers.length > (f.seller ? 10 : 15)) lines.push(`- … i ${sellers.length - (f.seller ? 10 : 15)} innych`)

  const months = group(pl, p => p.inv.issue_date.slice(0, 7)).sort((a, b) => a.key.localeCompare(b.key))
  if (months.length > 1 && months.length <= 24) {
    lines.push('', 'Wg miesięcy:')
    for (const m of months)
      lines.push(
        `- ${m.key.slice(5, 7)}.${m.key.slice(0, 4)}: ${m.count} faktur, netto ${pln(m.net)}, brutto ${pln(m.gross)}`,
      )
  }
  if (!f.categoryIds) {
    const cats = group(pl, p => (p.category_id && names.categories.get(p.category_id)) || 'bez kategorii').sort(
      (a, b) => b.net - a.net,
    )
    if (cats.length > 1 || cats[0]?.key !== 'bez kategorii') {
      lines.push('', 'Wg kategorii:')
      for (const c of cats.slice(0, 10)) lines.push(`- ${c.key}: netto ${pln(c.net)}, brutto ${pln(c.gross)}`)
    }
  }
  if (!f.projectIds) {
    const prj = group(pl, p => (p.project_id && names.projects.get(p.project_id)) || 'bez projektu').sort(
      (a, b) => b.net - a.net,
    )
    if (prj.length > 1 || prj[0]?.key !== 'bez projektu') {
      lines.push('', 'Wg projektów:')
      for (const c of prj.slice(0, 10)) lines.push(`- ${c.key}: netto ${pln(c.net)}, brutto ${pln(c.gross)}`)
    }
  }
  return lines.join('\n')
}

/** Okres z parametrów narzędzia: domyślnie od początku bieżącego roku do dziś; najwyżej 6 lat wstecz. */
export function resolvePeriod(
  from: string | null | undefined,
  to: string | null | undefined,
  today: string,
): { from: string; to: string } {
  const ok = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  let a = ok(from) ? from! : today.slice(0, 4) + '-01-01'
  let b = ok(to) ? to! : today
  if (a > b) [a, b] = [b, a]
  const min = `${Number(today.slice(0, 4)) - 6}-01-01`
  if (a < min) a = min
  return { from: a, to: b }
}

/**
 * Pytanie o wydatki / zakupy (WhatsApp kieruje je od razu do MiSKi, a nie do gotowych wzorców odpowiedzi).
 * Np. „ile wydaliśmy na toitoi w 2026”, „ile zapłaciliśmy orlenowi”, „koszty paliwa w marcu”.
 */
export function isSpendingQuestion(text: string): boolean {
  const t = text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '')
  return (
    /\bile\b.*\b(wydal|wydany|wydane|wydali|zaplacil|zaplacon|kosztowa|poszlo|zakupil|kupil)/.test(t) ||
    /\b(wydatki|wydatkow|zakupy|zakupow|koszty|kosztow)\b.*\b(u|na|w|dla|od|z)\b/.test(t)
  )
}
