import { XMLParser } from 'fast-xml-parser'
import type { ImportContractor, ImportInvoice, ParsedImport } from './types'
import { clean, normalizeNip, normalizeVatRate, parseAmount, parseDate } from './text'

/**
 * Odczyt plików JPK eksportowanych przez programy do faktur (fakturowo.pl, Fakturownia, inFakt, wFirma…):
 * - JPK_FA (3)/(4): pełne faktury sprzedaży z pozycjami,
 * - JPK_V7M/V7K: ewidencja sprzedaży (same nagłówki faktur, bez pozycji).
 * Z faktur zbierani są też kontrahenci (nabywcy).
 */

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
  isArray: name => ['Faktura', 'FakturaWiersz', 'SprzedazWiersz'].includes(name),
})

type Node = Record<string, unknown>

const txt = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (typeof v === 'object') return clean((v as Node)['#text'])
  return clean(v)
}
const amt = (v: unknown) => parseAmount(txt(v)) ?? 0
const sum = (n: Node, keys: string[]) => Math.round(keys.reduce((s, k) => s + amt(n[k]), 0) * 100) / 100

/** Czy tekst wygląda na plik JPK (do rozpoznania typu wgranego pliku). */
export function looksLikeJpk(text: string): boolean {
  return /<([a-z0-9]+:)?JPK[\s>]/i.test(text.slice(0, 5000))
}

export function parseJpk(xml: string): ParsedImport {
  let doc: Node
  try {
    doc = parser.parse(xml) as Node
  } catch {
    throw new Error('Nie udało się odczytać pliku XML. Sprawdź, czy to plik JPK pobrany z programu do faktur.')
  }
  const jpk = doc.JPK as Node | undefined
  if (!jpk) throw new Error('To nie jest plik JPK.')
  const header = (jpk.Naglowek ?? {}) as Node
  const code = header.KodFormularza as Node | string | undefined
  const sys = typeof code === 'object' ? String(code?.['@kodSystemowy'] ?? '') : ''
  const kod = (txt(code) ?? '').toUpperCase()

  if (kod === 'JPK_FA' || Array.isArray(jpk.Faktura)) return parseJpkFa(jpk, sys || 'JPK_FA')
  if (kod.startsWith('JPK_V7') || jpk.Ewidencja) return parseJpkV7(jpk, sys || kod)
  throw new Error(`Plik ${kod || 'JPK'} nie zawiera faktur sprzedaży. Pobierz z programu plik JPK_FA albo JPK_V7.`)
}

const NET_FA = [
  'P_13_1',
  'P_13_2',
  'P_13_3',
  'P_13_4',
  'P_13_5',
  'P_13_6',
  'P_13_6_1',
  'P_13_6_2',
  'P_13_6_3',
  'P_13_7',
  'P_13_8',
  'P_13_9',
  'P_13_10',
  'P_13_11',
]
const VAT_FA = ['P_14_1', 'P_14_2', 'P_14_3', 'P_14_4', 'P_14_5']

function invoiceType(rodzaj: string | null): string {
  const r = (rodzaj ?? 'VAT').toUpperCase()
  if (r.startsWith('KOREKTA')) return 'KOR'
  if (r === 'ZAL') return 'ZAL'
  if (r === 'ROZ') return 'ROZ'
  if (r === 'UPR') return 'UPR'
  return 'VAT'
}

function parseJpkFa(jpk: Node, label: string): ParsedImport {
  const out = empty('jpk_fa', label.replace(/\s+/g, ''))
  const faktury = (jpk.Faktura ?? []) as Node[]
  const wiersze = (jpk.FakturaWiersz ?? []) as Node[]
  const itemsByNumber = new Map<string, ImportInvoice['items']>()
  for (const w of wiersze) {
    const nr = txt(w.P_2B)
    if (!nr) continue
    const list = itemsByNumber.get(nr) ?? []
    list.push({
      name: txt(w.P_7) ?? 'Pozycja',
      unit: txt(w.P_8A),
      quantity: parseAmount(txt(w.P_8B)),
      unit_price: parseAmount(txt(w.P_9A)) ?? parseAmount(txt(w.P_9B)),
      net: parseAmount(txt(w.P_11)) ?? parseAmount(txt(w.P_11A)),
      vat_rate: normalizeVatRate(txt(w.P_12)),
    })
    itemsByNumber.set(nr, list)
  }
  for (const f of faktury) {
    const number = txt(f.P_2A)
    const issue = parseDate(txt(f.P_1))
    if (!number || !issue) {
      out.skipped.push({ ref: number ?? '(bez numeru)', reason: 'Brak numeru albo daty wystawienia' })
      continue
    }
    const net = sum(f, NET_FA)
    const vat = sum(f, VAT_FA)
    const grossRaw = parseAmount(txt(f.P_15))
    const prefix = (txt(f.P_5A) ?? 'PL').toUpperCase()
    const rawNip = txt(f.P_5B)
    const nip = prefix === 'PL' ? normalizeNip(rawNip) : null
    out.invoices.push({
      invoice_type: invoiceType(txt(f.RodzajFaktury)),
      number,
      issue_date: issue,
      sale_date: parseDate(txt(f.P_6)),
      due_date: null,
      counterparty_name: txt(f.P_3A),
      counterparty_nip: nip ?? (rawNip ? clean(`${prefix === 'PL' ? '' : prefix}${rawNip}`, 40) : null),
      counterparty_address: txt(f.P_3B),
      net_amount: net,
      vat_amount: vat,
      gross_amount: grossRaw ?? Math.round((net + vat) * 100) / 100,
      currency: (txt(f.KodWaluty) ?? 'UAH').toUpperCase().slice(0, 3),
      corrected_number: txt(f.NrFaKorygowanej),
      items: itemsByNumber.get(number) ?? [],
    })
  }
  out.contractors = contractorsFrom(out.invoices)
  if (!out.invoices.length) out.warnings.push('W pliku nie ma żadnych faktur.')
  return out
}

const NET_V7 = ['K_10', 'K_11', 'K_12', 'K_13', 'K_14', 'K_15', 'K_17', 'K_19', 'K_21', 'K_22']
const VAT_V7 = ['K_16', 'K_18', 'K_20']

function parseJpkV7(jpk: Node, label: string): ParsedImport {
  const out = empty('jpk_v7', label.replace(/\s+/g, '') || 'JPK_V7')
  const ewidencja = (jpk.Ewidencja ?? {}) as Node
  const rows = (ewidencja.SprzedazWiersz ?? []) as Node[]
  for (const r of rows) {
    const typ = (txt(r.TypDokumentu) ?? '').toUpperCase()
    // Raporty kasowe i dokumenty wewnętrzne to nie faktury
    if (typ === 'RO' || typ === 'WEW') continue
    const number = txt(r.DowodSprzedazy)
    const issue = parseDate(txt(r.DataWystawienia))
    if (!number || !issue) {
      out.skipped.push({ ref: number ?? '(bez numeru)', reason: 'Brak numeru albo daty wystawienia' })
      continue
    }
    const net = sum(r, NET_V7)
    const vat = sum(r, VAT_V7)
    const country = (txt(r.KodKrajuNadaniaTIN) ?? 'PL').toUpperCase()
    const rawNip = txt(r.NrKontrahenta)
    const nip = country === 'PL' ? normalizeNip(rawNip) : null
    const name = txt(r.NazwaKontrahenta)
    out.invoices.push({
      invoice_type: 'VAT',
      number,
      issue_date: issue,
      sale_date: parseDate(txt(r.DataSprzedazy)),
      due_date: null,
      counterparty_name: name && name.toLowerCase() !== 'brak' ? name : null,
      counterparty_nip:
        nip ??
        (rawNip && rawNip.toLowerCase() !== 'brak' ? clean(`${country === 'PL' ? '' : country}${rawNip}`, 40) : null),
      counterparty_address: null,
      net_amount: net,
      vat_amount: vat,
      gross_amount: Math.round((net + vat) * 100) / 100,
      currency: 'UAH',
      corrected_number: null,
      items: [],
    })
  }
  out.contractors = contractorsFrom(out.invoices)
  out.warnings.push('Plik JPK_V7 ma tylko podsumowania faktur (bez pozycji). Jeśli program pozwala, pobierz JPK_FA.')
  if (!out.invoices.length) out.warnings.push('W pliku nie ma faktur sprzedaży.')
  return out
}

function empty(format: ParsedImport['format'], label: string): ParsedImport {
  return { format, label, invoices: [], contractors: [], products: [], skipped: [], warnings: [] }
}

/** Rozbija adres jednolinijkowy („ul. Polna 1, 00-950 Warszawa”) na ulicę, kod i miasto. */
export function splitAddress(address: string | null): {
  address: string | null
  postal_code: string | null
  city: string | null
} {
  if (!address) return { address: null, postal_code: null, city: null }
  const m = address.match(/^(.*?)[,\s]+(\d{2}-\d{3})\s+(.+)$/)
  if (m) return { address: clean(m[1].replace(/,\s*$/, '')), postal_code: m[2], city: clean(m[3]) }
  const m2 = address.match(/^(\d{2}-\d{3})\s+([^,]+),\s*(.+)$/)
  if (m2) return { address: clean(m2[3]), postal_code: m2[1], city: clean(m2[2]) }
  return { address, postal_code: null, city: null }
}

/** Nabywcy z faktur, bez powtórzeń (po NIP, a bez NIP po nazwie). Najnowsze dane wygrywają. */
export function contractorsFrom(invoices: ImportInvoice[]): ImportContractor[] {
  const map = new Map<string, ImportContractor & { _date: string }>()
  for (const inv of invoices) {
    if (!inv.counterparty_name) continue
    const nip = normalizeNip(inv.counterparty_nip)
    const key = nip ? `nip:${nip}` : `name:${inv.counterparty_name.toLowerCase()}`
    const prev = map.get(key)
    if (prev && prev._date >= inv.issue_date) continue
    const addr = splitAddress(inv.counterparty_address)
    map.set(key, {
      name: inv.counterparty_name,
      nip,
      tax_id: nip ? null : inv.counterparty_nip,
      address: addr.address ?? prev?.address ?? null,
      postal_code: addr.postal_code ?? prev?.postal_code ?? null,
      city: addr.city ?? prev?.city ?? null,
      country: 'PL',
      email: null,
      phone: null,
      _date: inv.issue_date,
    })
  }
  return [...map.values()].map(({ _date, ...c }) => c)
}
