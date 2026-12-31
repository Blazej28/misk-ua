import { HOME_CURRENCY } from '@/lib/invoicing/home-currency'
/**
 * Faktury sprzedaży z PDF z innego programu (fakturowo.pl, Fakturownia, inFakt…), także z płatnościami:
 * „Zapłacono”, „Data płatności”, „Do zapłaty”. Działa na tekście z pozycjami (pdf.js), w przeglądarce i w testach.
 *
 * Jeden PDF może zawierać jedną fakturę („Pobierz ZIP” w fakturowo: osobny plik na fakturę)
 * albo wiele faktur („Pobierz PDF”: wszystko w jednym pliku) — dzielimy wtedy po licznikach stron „1/2”.
 */
import type { PdfItem } from '@/lib/pdf/text'
import type { ImportInvoice, ImportInvoiceItem, ImportPayment } from './types'
import { normalizeNip, normalizeVatRate, parseAmount, parseDate } from './text'
import { round2 } from '@/lib/utils'

export interface PdfInvoiceResult {
  invoice: ImportInvoice | null
  /** Sprzedawca z faktury (do sprawdzenia, czy to na pewno nasza sprzedaż) */
  seller_nip: string | null
  /** Powód pominięcia, gdy invoice === null (np. proforma, nota odsetkowa) */
  skip?: string
  /** Program, z którego pochodzi PDF (np. „fakturowo.pl”) */
  program: string | null
}

interface Line {
  y: number
  items: PdfItem[]
  text: string
}

const MONEY = /^-?\d{1,3}(?:[  ]\d{3})*(?:[,.]\d{2})(?:\s*(?:UAH|грн\.?|₴|PLN|zł|EUR|USD|GBP|CHF))?$/i
const DATE = /\b(\d{4}-\d{2}-\d{2}|\d{2}[-./]\d{2}[-./]\d{4})\b/
const isMoney = (s: string) => MONEY.test(s.trim())
const money = (s: string | null | undefined) => (s ? parseAmount(s.replace(/[A-Za-złА-Яа-яІіЇїЄєҐґ₴]+/g, '')) : null)
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

function toLines(items: PdfItem[]): Line[] {
  const rows: Line[] = []
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.find(r => Math.abs(r.y - it.y) <= 2)
    if (row) row.items.push(it)
    else rows.push({ y: it.y, items: [it], text: '' })
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x)
    r.text = r.items.map(i => i.s).join('  ')
  }
  return rows.sort((a, b) => b.y - a.y)
}

/** Strony należące do jednej faktury: licznik „1 / 2” w stopce zaczyna nową fakturę. */
export function splitPdfInvoices(pages: PdfItem[][]): PdfItem[][][] {
  const counter = (p: PdfItem[]) => {
    for (const it of p) {
      const m = it.s.match(/^(?:strona\s*)?(\d+)\s*(?:\/|z)\s*(\d+)$/i)
      if (m && it.y < 80) return { n: Number(m[1]), of: Number(m[2]) }
    }
    return null
  }
  const out: PdfItem[][][] = []
  for (const p of pages) {
    const c = counter(p)
    const startsNew = c ? c.n === 1 : hasInvoiceTitle(p) && !!out.length && out[out.length - 1].some(hasInvoiceTitle)
    if (!out.length || startsNew) out.push([p])
    else out[out.length - 1].push(p)
  }
  return out
}

const TITLE = /^(faktura|korekta|nota|rachunek|duplikat|paragon|proforma|faktura pro ?forma)\b/i
function hasInvoiceTitle(p: PdfItem[]) {
  return p.some(i => TITLE.test(i.s) && /\d/.test(i.s) && /[\/\-]/.test(i.s))
}

/** Najbliższa wartość dla etykiety: w tym samym elemencie („Data: …”), po prawej w tym samym wierszu albo tuż pod spodem. */
function valueFor(
  lines: Line[],
  label: RegExp,
  accept: (s: string) => boolean,
  below = true,
): { value: string; y: number } | null {
  for (const line of lines) {
    for (let i = 0; i < line.items.length; i++) {
      const it = line.items[i]
      const m = it.s.match(label)
      if (!m) continue
      const rest = it.s
        .slice((m.index ?? 0) + m[0].length)
        .replace(/^[\s:.-]+/, '')
        .trim()
      if (rest && accept(rest)) return { value: rest, y: line.y }
      const right = line.items.slice(i + 1).find(x => x.x > it.x)
      if (right && accept(right.s)) return { value: right.s, y: line.y }
      if (!below) continue
      // pod spodem (układ „etykieta nad wartością”)
      const under = lines.find(
        l => l.y < line.y && line.y - l.y <= 22 && l.items.some(x => Math.abs(x.x - it.x) < 60 && accept(x.s)),
      )
      if (under) {
        const x = under.items.find(x => Math.abs(x.x - it.x) < 60 && accept(x.s))!
        return { value: x.s, y: under.y }
      }
    }
  }
  return null
}

const dateOf = (s: string | undefined | null) => {
  const m = s?.match(DATE)
  return m ? parseDate(m[1]) : null
}

interface Party {
  name: string | null
  nip: string | null
  address: string | null
}

/** Dane sprzedawcy i nabywcy z bloków pod nagłówkami (obok siebie albo jeden pod drugim). */
function parties(lines: Line[]): { seller: Party; buyer: Party } {
  const find = (re: RegExp) => {
    for (const l of lines) for (const it of l.items) if (re.test(it.s.trim())) return { it, y: l.y }
    return null
  }
  const sh = find(/^(sprzedawca|wystawca|zleceniobiorca|wykonawca|usługodawca|dostawca):?$/i)
  const bh = find(/^(nabywca|kupujący|płatnik|zleceniodawca|zamawiający|usługobiorca|odbiorca):?$/i)
  const empty: Party = { name: null, nip: null, address: null }
  if (!bh) return { seller: empty, buyer: empty }
  const sideBySide = sh && Math.abs(sh.y - bh.y) <= 4
  const split = sideBySide ? (sh!.it.x + bh.it.x) / 2 : null
  const block = (h: { it: PdfItem; y: number }, side: 'left' | 'right' | null, stopY: number | null): Party => {
    const out: string[] = []
    let lastY = h.y
    for (const l of lines) {
      if (l.y >= h.y) continue
      if (stopY !== null && l.y <= stopY) break
      if (lastY - l.y > 22) break
      const its = l.items.filter(i => (side === 'left' ? i.x < split! : side === 'right' ? i.x >= split! : true))
      if (!its.length) continue
      const t = its
        .map(i => i.s)
        .join(' ')
        .trim()
      if (/^(odbiorca|sprzedawca|nabywca|zleceniodawca|zleceniobiorca)\b/i.test(t)) break
      out.push(t)
      lastY = l.y
    }
    const nipIdx = out.findIndex(t => /\bNIP\b/i.test(t))
    const nipLine = nipIdx >= 0 ? out[nipIdx] : null
    const name = (nipIdx > 0 ? out.slice(0, nipIdx) : out.slice(0, 1)).join(' ').replace(/\s+/g, ' ').trim() || null
    const rest = out
      .slice(nipIdx >= 0 ? nipIdx + 1 : 1)
      .filter(t => !/^(tel|e-?mail|www|bdo|regon|krs|konto|bank)/i.test(t))
    return {
      name,
      nip: nipLine ? normalizeNip(nipLine.replace(/.*NIP[:\s]*/i, '')) : null,
      address: rest.slice(0, 3).join(', ') || null,
    }
  }
  if (sideBySide) return { seller: block(sh!, 'left', null), buyer: block(bh, 'right', null) }
  return {
    seller: sh ? block(sh, null, sh.y > bh.y ? bh.y : null) : empty,
    buyer: block(bh, null, sh && sh.y < bh.y ? sh.y : null),
  }
}

const METHODS: Array<[RegExp, ImportPayment['method']]> = [
  [/przelew|transfer/i, 'transfer'],
  [/gotów|gotow/i, 'cash'],
  [/kart/i, 'card'],
  [/kompens/i, 'compensation'],
]

/** Pozycje faktury z tabeli (wiersz zaczyna się od Lp., stawka VAT jest kotwicą kolumn kwot). */
function itemsOf(lines: Line[], headerY: number | null, endY: number | null): ImportInvoiceItem[] {
  if (headerY === null) return []
  const out: ImportInvoiceItem[] = []
  let cur: ImportInvoiceItem | null = null
  for (const l of lines) {
    if (l.y >= headerY - 4) continue
    if (endY !== null && l.y <= endY) break
    const first = l.items[0]
    const rateIdx = l.items.findIndex(i => /^(\d{1,2}\s?%|zw\.?|np\.?|oo|0\s?%)$/i.test(i.s.trim()))
    if (first && /^\d{1,3}\.?$/.test(first.s) && first.x < 60 && rateIdx > 0) {
      const texts = l.items.slice(1).filter(i => !isMoney(i.s) && !/^[\d.,]+$/.test(i.s) && i !== l.items[rateIdx])
      const nums = l.items.slice(1).filter(i => isMoney(i.s) || /^[\d.,\s]+$/.test(i.s))
      const before = nums.filter(i => i.x < l.items[rateIdx].x)
      const after = nums.filter(i => i.x > l.items[rateIdx].x)
      const name = texts.length > 1 ? texts.slice(0, -1) : texts
      const unit = texts.length > 1 ? texts[texts.length - 1].s : null
      const qty = before.length >= 3 ? parseAmount(before[0].s) : null
      cur = {
        name: name.map(i => i.s).join(' '),
        unit: unit && unit.length <= 12 ? unit : null,
        quantity: qty,
        unit_price: before.length >= 3 ? money(before[1].s) : null,
        net: before.length ? money(before[before.length - 1].s) : null,
        vat_rate: normalizeVatRate(l.items[rateIdx].s),
      }
      if (cur.unit === null && texts.length > 1) cur.name = texts.map(i => i.s).join(' ')
      void after
      out.push(cur)
    } else if (
      cur &&
      l.items.every(i => !isMoney(i.s)) &&
      l.items[0].x < 200 &&
      !/^(w tym|razem|suma)/i.test(l.text.trim())
    ) {
      // kontynuacja nazwy w kolejnym wierszu
      const t = l.items
        .filter(i => i.x < 260)
        .map(i => i.s)
        .join(' ')
      if (t) cur.name = `${cur.name} ${t}`.trim()
    }
  }
  for (const it of out) it.name = it.name.replace(/\s+/g, ' ').slice(0, 512) || 'Pozycja'
  return out
}

/** Jedna faktura z jej stron. */
export function parseInvoicePages(pages: PdfItem[][]): PdfInvoiceResult {
  const lines = pages.flatMap((p, i) => toLines(p).map(l => ({ ...l, y: l.y - i * 10000 })))
  const all = lines.map(l => l.text).join('\n')
  const program = /fakturowo\.pl/i.test(all)
    ? 'fakturowo.pl'
    : /fakturownia/i.test(all)
      ? 'Fakturownia'
      : /infakt/i.test(all)
        ? 'inFakt'
        : /wfirma/i.test(all)
          ? 'wFirma'
          : null

  // Tytuł i numer
  let title: string | null = null
  let number: string | null = null
  for (const l of lines) {
    for (const it of l.items) {
      const t = it.s.trim()
      if (!TITLE.test(t)) continue
      const m = t.match(/(?:nr\.?|numer)?\s*([A-Za-z0-9][\w\/\-.]*\d[\w\/\-.]*)\s*$/i)
      if (m && /[\/\-]/.test(m[1])) {
        title = t
        number = m[1]
        break
      }
      // numer w następnym elemencie („Faktura VAT nr” + „12/2025”)
      const next = l.items[l.items.indexOf(it) + 1]
      if (next && /^[A-Za-z0-9][\w\/\-.]*\d[\w\/\-.]*$/.test(next.s) && /[\/\-]/.test(next.s)) {
        title = t
        number = next.s
        break
      }
    }
    if (number) break
  }
  if (!number) {
    const nr = valueFor(lines, /^(numer faktury|faktura nr|nr faktury)/i, s => /\d/.test(s) && s.length < 60)
    if (nr) {
      number = nr.value.trim()
      title = 'Faktura'
    }
  }
  const t = norm(title ?? '')
  const { seller, buyer } = parties(lines)
  const base = { seller_nip: seller.nip, program }
  if (!number) return { ...base, invoice: null, skip: 'Nie rozpoznano numeru faktury' }
  if (/pro ?forma/.test(t)) return { ...base, invoice: null, skip: 'Faktura proforma (nie jest fakturą VAT)' }
  if (/^nota/.test(t)) return { ...base, invoice: null, skip: 'Nota (nie jest fakturą VAT)' }
  if (/^paragon/.test(t)) return { ...base, invoice: null, skip: 'Paragon' }
  const invoice_type = /korekt|koryguj/.test(t)
    ? 'KOR'
    : /zaliczk/.test(t)
      ? 'ZAL'
      : /końcow|koncow|rozlicz/.test(t)
        ? 'ROZ'
        : 'VAT'

  const issue = valueFor(lines, /data wystawienia/i, s => DATE.test(s))
  const sale = valueFor(lines, /data (sprzedaży|dostawy|wykonania|zakończenia dostawy)/i, s => DATE.test(s))
  const due = valueFor(lines, /termin płatności/i, s => DATE.test(s))
  const issue_date = dateOf(issue?.value) ?? null
  if (!issue_date) return { ...base, invoice: null, skip: `${number}: nie rozpoznano daty wystawienia` }

  // Sumy: ostatni wiersz „Razem” (przy korekcie to różnica), a bez niego „Wartość netto / Kwota VAT / Wartość brutto”
  let net: number | null = null
  let vat: number | null = null
  let gross: number | null = null
  const razem = [...lines]
    .reverse()
    .find(l => /^(razem|suma)\b/i.test((l.items.find(i => i.x > 150 && !isMoney(i.s))?.s ?? l.text).trim()))
  if (razem) {
    const nums = razem.items.filter(i => isMoney(i.s)).map(i => money(i.s)!)
    if (nums.length >= 3) [net, vat, gross] = nums.slice(-3)
  }
  if (gross === null) {
    net = money(valueFor(lines, /^wartość netto$/i, isMoney, false)?.value)
    vat = money(valueFor(lines, /^(kwota|wartość) vat$/i, isMoney, false)?.value)
    gross = money(valueFor(lines, /^wartość brutto$/i, isMoney, false)?.value)
  }
  if (gross === null) gross = money(valueFor(lines, /^(razem do zapłaty|do zapłaty razem|razem)$/i, isMoney)?.value)
  if (gross === null) return { ...base, invoice: null, skip: `${number}: nie rozpoznano kwoty brutto` }
  if (net === null && vat !== null) net = round2(gross - vat)
  if (vat === null && net !== null) vat = round2(gross - net)
  if (net === null) {
    net = gross
    vat = 0
  }
  const currency = (
    all.match(/\b(EUR|USD|GBP|CHF|PLN)\b/) && !/\bUAH\b|грн/.test(all)
      ? all.match(/\b(EUR|USD|GBP|CHF|PLN)\b/)![1]
      : HOME_CURRENCY
  ) as string

  // Pozycje
  const header = lines.find(l => l.items.some(i => /^lp\.?$/i.test(i.s.trim())))
  const end = lines.find(
    l => header && l.y < header.y && /^(w tym|razem|suma)\b/i.test((l.items.find(i => i.x > 150)?.s ?? '').trim()),
  )
  const items = invoice_type === 'KOR' ? [] : itemsOf(lines, header?.y ?? null, end?.y ?? null)

  // Płatność
  const paidV = valueFor(lines, /^zapłacono\b/i, isMoney)
  const leftV = valueFor(lines, /^(do zapłaty|pozostało do zapłaty|pozostaje do zapłaty)\b/i, isMoney)
  const payDate = valueFor(lines, /^data (płatności|zapłaty)$/i, s => DATE.test(s))
  const methodV = valueFor(lines, /^(sposób|forma) płatności\b/i, s => s.length < 80)
  const methodText = methodV?.value ?? ''
  const method = METHODS.find(([re]) => re.test(methodText))?.[1] ?? null
  let payment: ImportPayment | null = null
  const paid = money(paidV?.value)
  const left = money(leftV?.value)
  if (paid !== null || left !== null || /zapłacono/i.test(methodText)) {
    let p = paid ?? (left !== null ? round2(Math.max(0, gross - left)) : gross)
    if (paid === null && left === null) p = gross // „zapłacono przelewem” bez kwot = całość
    payment = {
      paid_amount: round2(Math.min(p, Math.max(gross, p))),
      payment_date: dateOf(payDate?.value) ?? null,
      remaining: round2(Math.max(0, left ?? gross - p)),
      method,
      retention_amount: 0,
    }
  } else if (program === 'fakturowo.pl') {
    // fakturowo drukuje „Zapłacono” zawsze, gdy była wpłata; brak = nic nie zapłacono
    payment = { paid_amount: 0, payment_date: null, remaining: gross, method, retention_amount: 0 }
  }

  const ksef = all.match(/\b(\d{10}-\d{8}-[0-9A-F]{6,}-[0-9A-F]{2})\b/i)?.[1] ?? null
  const corrected =
    invoice_type === 'KOR'
      ? ((all.match(/(?:dotyczy|korygowan\w*)[^\n]*?([A-Z0-9][\w\-.]*\/[\w\/\-.]*\d)\s+z\s+dnia/i) ??
          all.match(/(?:dotyczy|korygowan\w*)[^\n]*?(?:nr\.?\s*)([A-Z0-9][\w\/\-.]*\d[\w\/\-.]*)/i))?.[1] ?? null)
      : null
  const notesIdx = lines.findIndex(l => /^uwagi:?$/i.test(l.items[0]?.s.trim() ?? ''))
  const noteLines: string[] = []
  if (notesIdx >= 0) {
    let lastY = lines[notesIdx].y
    for (const l of lines.slice(notesIdx + 1)) {
      if (lastY - l.y > 22 || /podpis|zeskanuj|fakturowo\.pl/i.test(l.text)) break
      noteLines.push(l.text.trim())
      lastY = l.y
    }
  }
  const notes = noteLines.join(' ').replace(/\s+/g, ' ').slice(0, 1000) || null

  return {
    ...base,
    invoice: {
      invoice_type,
      number,
      issue_date,
      sale_date: dateOf(sale?.value),
      due_date: dateOf(due?.value),
      counterparty_name: buyer.name,
      counterparty_nip: buyer.nip,
      counterparty_address: buyer.address,
      net_amount: net,
      vat_amount: vat ?? 0,
      gross_amount: gross,
      currency,
      corrected_number: corrected,
      items,
      ksef_number: ksef,
      notes,
      payment,
    },
  }
}

/** Wszystkie faktury z jednego PDF. */
export function parseInvoicePdf(pages: PdfItem[][]): PdfInvoiceResult[] {
  return splitPdfInvoices(pages).map(parseInvoicePages)
}

/**
 * Czy pozostała kwota wygląda na kaucję gwarancyjną: coś zapłacono, a zostało niewiele (do 15% brutto).
 * Typowo kontrahent zatrzymuje 1–10% wartości do końca gwarancji.
 */
export function looksLikeRetention(p: ImportPayment | null | undefined, gross: number): boolean {
  if (!p || p.paid_amount <= 0 || p.remaining <= 0.005 || gross <= 0) return false
  return p.remaining <= gross * 0.15 + 0.005
}
