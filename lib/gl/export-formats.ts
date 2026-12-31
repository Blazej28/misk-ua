/**
 * Eksport ksiąg do innych programów księgowych.
 *
 * - Symfonia Finanse i Księgowość: „Import specjalny”, format tekstowy AMS (sekcje Dokument{ … Zapis{ … } }),
 *   pola wg „Specyfikacji sekcji wyjściowych (dla FK)” w pomocy Symfonii; kodowanie Windows-1250.
 * - enova365 i inne programy: CSV dekretów (wiersz = zapis na koncie) i CSV kontrahentów, separator „;”, UTF-8 z BOM.
 * - Comarch ERP Optima nie ma publicznego formatu dekretów: rejestry VAT wczytuje z pliku JPK_V7
 *   (Rejestry VAT → „Import do rej. VAT”), który program już tworzy.
 */

import type { JpkKrEntry } from './jpk-kr-pd'
import { noFormula } from '@/lib/security/csv-safe'
import { todayInCountry } from '@/lib/today'

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2)

/** Pole sekcji AMS: bez znaków nowej linii i klamer, które psują strukturę pliku. */
function amsValue(v: unknown, max?: number): string {
  let t = String(v ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[{}]/g, '')
    .trim()
  if (max) t = t.slice(0, max)
  return t
}

/** Rodzaj dokumentu Symfonii (sprzedaży, zakupu, pieniężny) i wzorzec „ObsługujJak” wg dziennika. */
function symfoniaKind(journal: string): { rodzaj: string; jak: string } {
  const j = journal.toUpperCase()
  if (j === 'SPR' || j === 'SP' || j === 'FS') return { rodzaj: 'sprzedaży', jak: 'FVS' }
  if (j === 'ZAK' || j === 'FZ' || j === 'KOS') return { rodzaj: 'zakupu', jak: 'FVZ' }
  if (j === 'BANK' || j === 'KASA' || j === 'WB' || j === 'RK') return { rodzaj: 'pieniężny', jak: 'WB' }
  return { rodzaj: 'zakupu', jak: 'PK' }
}

/**
 * Plik importu specjalnego Symfonii FK (format AMS). Każdy dowód to sekcja Dokument z zapisami Zapis
 * (strona 0 = Wn, 1 = Ma, kwota w zł, konto). Bilans otwarcia (BO) i dekret zamknięcia (ZAM) pomijamy:
 * w Symfonii robi się je jej własnymi funkcjami.
 */
export function symfoniaAms(entries: JpkKrEntry[]): string {
  const out: string[] = [`// Eksport z MiSK – Moja Interaktywna Super Księgowa, ${todayInCountry()}`]
  for (const e of entries) {
    if (e.journal === 'BO' || e.journal === 'ZAM' || !e.lines.length) continue
    const { rodzaj, jak } = symfoniaKind(e.journal)
    const total = e.lines.filter(l => l.side === 'Wn').reduce((s, l) => s + l.amount, 0)
    out.push('Dokument{')
    out.push(`nazwa =${amsValue(e.doc_number, 40)}`)
    out.push(`DataDok =${e.doc_date}`)
    out.push(`DataOper =${e.operation_date || e.doc_date}`)
    out.push(`Datawpl =${e.booking_date || e.doc_date}`)
    out.push(`rodzaj_dok =${rodzaj}`)
    out.push(`ObsługujJak =${jak}`)
    out.push(`tresc =${amsValue(e.description, 60)}`)
    out.push(`Kwota =${money(total)}`)
    if (e.counterparty_nip) out.push(`nip =${amsValue(e.counterparty_nip.replace(/\D/g, ''), 20)}`)
    for (const l of e.lines) {
      out.push('Zapis{')
      out.push('Pozycja =0')
      out.push(`strona =${l.side === 'Wn' ? 0 : 1}`)
      out.push(`kwota =${money(l.amount)}`)
      out.push(`Konto =${amsValue(l.account_number)}`)
      out.push('zapisRownolegly =0')
      if (l.description) out.push(`opis =${amsValue(l.description, 60)}`)
      out.push('}')
    }
    out.push('}')
  }
  return out.join('\r\n') + '\r\n'
}

// Windows-1250: znaki polskie i kilka typowych; reszta ASCII albo „?”.
const CP1250: Record<string, number> = {
  ą: 0xb9,
  ć: 0xe6,
  ę: 0xea,
  ł: 0xb3,
  ń: 0xf1,
  ó: 0xf3,
  ś: 0x9c,
  ź: 0x9f,
  ż: 0xbf,
  Ą: 0xa5,
  Ć: 0xc6,
  Ę: 0xca,
  Ł: 0xa3,
  Ń: 0xd1,
  Ó: 0xd3,
  Ś: 0x8c,
  Ź: 0x8f,
  Ż: 0xaf,
  ä: 0xe4,
  ö: 0xf6,
  ü: 0xfc,
  Ä: 0xc4,
  Ö: 0xd6,
  Ü: 0xdc,
  ß: 0xdf,
  é: 0xe9,
  É: 0xc9,
  č: 0xe8,
  Č: 0xc8,
  ř: 0xf8,
  Ř: 0xd8,
  š: 0x9a,
  Š: 0x8a,
  ž: 0x9e,
  Ž: 0x8e,
  ý: 0xfd,
  á: 0xe1,
  í: 0xed,
  '„': 0x84,
  '”': 0x94,
  '–': 0x96,
  '—': 0x97,
  '§': 0xa7,
  '°': 0xb0,
}
export function toCp1250(text: string): Buffer {
  const bytes: number[] = []
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    if (c < 0x80) bytes.push(c)
    else bytes.push(CP1250[ch] ?? 0x3f)
  }
  return Buffer.from(bytes)
}

const csvCell = (v: unknown) => {
  const t = typeof v === 'number' ? String(v) : noFormula(String(v ?? ''))
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}
export const csv = (rows: unknown[][]) => '﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n'
const plMoney = (n: number) => money(n).replace('.', ',')

/** CSV dekretów: jeden wiersz na zapis (dowód, daty, dziennik, konto, strona, kwota, kontrahent, KSeF). */
export function entriesCsv(entries: JpkKrEntry[]): string {
  const rows: unknown[][] = [
    [
      'Lp. dowodu',
      'Dziennik',
      'Numer dowodu',
      'Data dowodu',
      'Data operacji',
      'Data księgowania',
      'Opis dowodu',
      'Konto',
      'Strona',
      'Kwota',
      'Opis zapisu',
      'NIP kontrahenta',
      'Kontrahent',
      'Numer KSeF',
    ],
  ]
  for (const e of entries) {
    for (const l of e.lines) {
      rows.push([
        e.entry_no ?? '',
        e.journal,
        e.doc_number,
        e.doc_date,
        e.operation_date || e.doc_date,
        e.booking_date || e.doc_date,
        e.description,
        l.account_number,
        l.side,
        plMoney(l.amount),
        l.description ?? '',
        (l.counterparty_nip ?? e.counterparty_nip ?? '').replace(/\D/g, ''),
        l.counterparty_name ?? e.counterparty_name ?? '',
        e.ksef_number ?? '',
      ])
    }
  }
  return csv(rows)
}

export interface ExportContractor {
  name: string
  nip: string | null
  address?: string | null
  city?: string | null
  email?: string | null
}

/** Kod kontrahenta dla programów, które go wymagają: NIP, a bez NIP skrót nazwy. */
export function contractorCode(c: ExportContractor): string {
  const nip = (c.nip ?? '').replace(/\D/g, '')
  if (nip) return nip
  return (
    c.name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .replace(/Ł/g, 'L')
      .replace(/[^A-Za-z0-9]+/g, '')
      .toUpperCase()
      .slice(0, 20) || 'KONTRAHENT'
  )
}

/** CSV kontrahentów: kod, nazwa, NIP, adres, miejscowość, e-mail. */
export function contractorsCsv(list: ExportContractor[]): string {
  const rows: unknown[][] = [['Kod', 'Nazwa', 'NIP', 'Adres', 'Miejscowość', 'E-mail']]
  const seen = new Set<string>()
  for (const c of list) {
    let code = contractorCode(c)
    for (let i = 2; seen.has(code); i++) code = `${contractorCode(c).slice(0, 17)}-${i}`
    seen.add(code)
    rows.push([code, c.name, (c.nip ?? '').replace(/\D/g, ''), c.address ?? '', c.city ?? '', c.email ?? ''])
  }
  return csv(rows)
}

/** Kontrahenci z dekretów (gdy firma nie ma faktur w programie, np. księgi przeniesione z innego systemu). */
export function contractorsFromEntries(entries: JpkKrEntry[]): ExportContractor[] {
  const map = new Map<string, ExportContractor>()
  for (const e of entries) {
    const pairs = [
      [e.counterparty_nip, e.counterparty_name],
      ...e.lines.map(l => [l.counterparty_nip, l.counterparty_name]),
    ]
    for (const [nip, name] of pairs) {
      if (!name) continue
      const n = (nip ?? '').replace(/\D/g, '')
      const key = n || name.toLowerCase().trim()
      if (!map.has(key)) map.set(key, { name, nip: n || null })
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}
