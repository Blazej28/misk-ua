/**
 * Wyciąg za okres jako zwykły tekst (TXT) i PDF – z tych samych operacji co plik MT940
 * („Wyciąg MT940 / PDF / TXT” na Wyciągach bankowych i w szczegółach rachunku). Dla księgowych, które
 * chcą wyciąg do przeczytania, wydruku albo do akt, a nie do importu.
 * To zestawienie z MiSK na podstawie operacji z banku, nie dokument banku.
 */

import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { round2 } from '@/lib/utils'
import type { Mt940Tx } from '@/lib/bank/mt940-export'

export interface StatementInput {
  company: { name: string | null; nip: string | null }
  account: string
  accountName: string | null
  bankName: string | null
  currency: string
  from: string
  to: string
  /** Saldo na początek okresu; null = nieznane (bez połączenia z bankiem albo bez uprawnienia „Stan konta”). */
  opening: number | null
  transactions: Mt940Tx[]
  /** Kiedy plik powstał (do stopki), domyślnie teraz */
  generatedAt?: Date
}

export const STATEMENT_NOTE =
  'Zestawienie operacji z MiSK (z połączenia z bankiem i z wgranych wyciągów). Nie jest to dokument wystawiony przez bank.'

/** 1234.5 → „1 234,50”, -9876.5 → „-9 876,50” (spacja tysięcy także przy 4 cyfrach, jak w wyciągach bankowych) */
export const amountText = (n: number) => {
  const [int, dec] = Math.abs(round2(n)).toFixed(2).split('.')
  return `${round2(n) < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec}`
}

/** 2026-11-05 → 05.11.2026 */
const plDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** NRB z odstępami: „85 1020 1811 0000 0902 0387 2199” */
export function prettyNrb(raw: string | null | undefined): string {
  const s = String(raw ?? '').replace(/[\s-]/g, '')
  const m = /^([A-Z]{2})?(\d{26})$/i.exec(s)
  if (!m) return s
  const d = m[2]
  return `${m[1] ? m[1].toUpperCase() + ' ' : ''}${d.slice(0, 2)} ${d
    .slice(2)
    .replace(/(\d{4})/g, '$1 ')
    .trim()}`
}

const oneLine = (s: string | null | undefined) =>
  String(s ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

interface Prepared {
  txs: (Mt940Tx & { balance: number | null })[]
  inflow: number
  outflow: number
  inCount: number
  outCount: number
  closing: number | null
}

function prepare(p: StatementInput): Prepared {
  const sorted = [...p.transactions].sort((a, b) => a.booking_date.localeCompare(b.booking_date))
  let running = p.opening
  let inflow = 0
  let outflow = 0
  let inCount = 0
  let outCount = 0
  const txs = sorted.map(t => {
    const amount = Number(t.amount)
    if (amount >= 0) {
      inflow += amount
      inCount++
    } else {
      outflow += -amount
      outCount++
    }
    running = running == null ? null : round2(running + amount)
    return { ...t, amount, balance: running }
  })
  return {
    txs,
    inflow: round2(inflow),
    outflow: round2(outflow),
    inCount,
    outCount,
    closing: p.opening == null ? null : round2(p.opening + inflow - outflow),
  }
}

function headerLines(p: StatementInput, d: Prepared): [string, string][] {
  const cur = p.currency
  const rows: [string, string][] = [
    ['Firma', [oneLine(p.company.name), p.company.nip ? `NIP ${p.company.nip}` : ''].filter(Boolean).join(', ')],
    ['Rachunek', [prettyNrb(p.account), p.accountName, p.bankName].filter(Boolean).join(' · ')],
    ['Okres', `${plDate(p.from)} – ${plDate(p.to)}`],
  ]
  if (p.opening != null) rows.push(['Saldo początkowe', `${amountText(p.opening)} ${cur}`])
  rows.push(['Wpływy', `${amountText(d.inflow)} ${cur} (liczba operacji: ${d.inCount})`])
  rows.push(['Wydatki', `${amountText(d.outflow)} ${cur} (liczba operacji: ${d.outCount})`])
  if (d.closing != null) rows.push(['Saldo końcowe', `${amountText(d.closing)} ${cur}`])
  else rows.push(['Saldo', 'nieznane (rachunek bez połączenia z bankiem albo brak uprawnienia „Stan konta”)'])
  return rows
}

/** Wyciąg jako zwykły tekst: nagłówek z saldami i sumami, potem każda operacja w kilku liniach. UTF-8, CRLF. */
export function buildStatementText(p: StatementInput): string {
  const d = prepare(p)
  const cur = p.currency
  const out: string[] = ['WYCIĄG Z RACHUNKU', '='.repeat(78)]
  for (const [k, v] of headerLines(p, d)) out.push(`${(k + ':').padEnd(18)}${v}`)
  out.push('='.repeat(78), '')
  if (!d.txs.length) out.push('Brak operacji w tym okresie.')
  d.txs.forEach((t, i) => {
    const amount = `${t.amount < 0 ? '-' : '+'}${amountText(Math.abs(t.amount))} ${cur}`
    const balance = t.balance == null ? '' : `saldo ${amountText(t.balance)} ${cur}`
    out.push(
      `${String(i + 1).padStart(4)}. ${plDate(t.booking_date)}  ${amount.padStart(20)}${balance ? '   ' + balance : ''}`,
    )
    const who = oneLine(t.counterparty_name)
    const acc = prettyNrb(t.counterparty_account)
    if (who || acc) out.push(`      ${t.amount < 0 ? 'Odbiorca' : 'Nadawca'}: ${[who, acc].filter(Boolean).join(', ')}`)
    const title = oneLine(t.title)
    if (title) out.push(`      Tytuł: ${title}`)
    const ref = oneLine(t.bank_ref)
    if (ref) out.push(`      Nr ref.: ${ref}`)
    out.push('')
  })
  out.push('-'.repeat(78), STATEMENT_NOTE, `Wygenerowano: ${stamp(p.generatedAt)}`)
  return out.join('\r\n') + '\r\n'
}

const stamp = (d = new Date()) =>
  d.toLocaleString(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Dzieli tekst na linie mieszczące się w szerokości (długie słowa – na znaki). */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = oneLine(text).split(' ').filter(Boolean)
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next
      continue
    }
    if (line) out.push(line)
    line = w
    while (font.widthOfTextAtSize(line, size) > width) {
      let i = line.length
      while (i > 1 && font.widthOfTextAtSize(line.slice(0, i), size) > width) i--
      out.push(line.slice(0, i))
      line = line.slice(i)
    }
  }
  if (line) out.push(line)
  return out
}

/** Bez emoji i znaków spoza czcionki (Liberation Sans ma łacinę, cyrylicę i grekę). */
const safe = (s: string) => s.replace(/[^ -ɏͰ-ӿ–—‘-„…€·]/g, ' ')

const A4: [number, number] = [595.28, 841.89]
const M = 40

/** Wyciąg w PDF (A4): nagłówek z saldami i sumami, tabela operacji z saldem po operacji, numery stron. */
export async function buildStatementPdf(
  p: StatementInput,
  fonts: { regular: Uint8Array; bold: Uint8Array },
): Promise<Uint8Array> {
  const d = prepare(p)
  const cur = p.currency
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(fonts.regular, { subset: true })
  const bold = await doc.embedFont(fonts.bold, { subset: true })
  doc.setTitle(`Wyciąg ${prettyNrb(p.account)} ${p.from} – ${p.to}`)
  doc.setCreator('MiSK')

  const grey = rgb(0.42, 0.42, 0.42)
  const ink = rgb(0.1, 0.1, 0.1)
  const line = rgb(0.85, 0.85, 0.85)
  const withBalance = p.opening != null
  // Kolumny: Lp. | Data | Kontrahent | Tytuł | Kwota | Saldo
  const cols = withBalance
    ? { lp: 22, date: 52, who: 140, title: 161, amount: 70, balance: 70 }
    : { lp: 22, date: 52, who: 160, title: 211, amount: 70, balance: 0 }
  const x = {
    lp: M,
    date: M + cols.lp,
    who: M + cols.lp + cols.date,
    title: M + cols.lp + cols.date + cols.who,
    amountR: M + cols.lp + cols.date + cols.who + cols.title + cols.amount - 4,
    balanceR: A4[0] - M,
  }

  let page!: PDFPage
  let y = 0
  const text = (s: string, xx: number, yy: number, size: number, font = regular, color = ink) =>
    page.drawText(safe(s), { x: xx, y: yy, size, font, color })
  const right = (s: string, xr: number, yy: number, size: number, font = regular, color = ink) =>
    text(s, xr - font.widthOfTextAtSize(safe(s), size), yy, size, font, color)

  const tableHead = () => {
    const s = 7.5
    text('Lp.', x.lp, y - s, s, bold, grey)
    text('Data', x.date, y - s, s, bold, grey)
    text('Kontrahent', x.who, y - s, s, bold, grey)
    text('Tytuł', x.title, y - s, s, bold, grey)
    right(`Kwota (${cur})`, x.amountR, y - s, s, bold, grey)
    if (withBalance) right('Saldo', x.balanceR, y - s, s, bold, grey)
    y -= s + 5
    page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.6, color: grey })
    y -= 4
  }
  const newPage = () => {
    page = doc.addPage(A4)
    y = A4[1] - M
  }

  // Nagłówek
  newPage()
  text('Wyciąg z rachunku', M, y - 16, 16, bold)
  y -= 28
  for (const [k, v] of headerLines(p, d)) {
    const vl = wrap(v, regular, 9.5, A4[0] - 2 * M - 95)
    text(k, M, y - 9.5, 9.5, regular, grey)
    vl.forEach((l, i) => text(l, M + 95, y - 9.5 - i * 12, 9.5, k.startsWith('Saldo') ? bold : regular))
    y -= 12 * Math.max(1, vl.length) + 1
  }
  y -= 10
  tableHead()

  const size = 8
  const lh = 10
  if (!d.txs.length) {
    text('Brak operacji w tym okresie.', M, y - size, size, regular, grey)
    y -= lh
  }
  d.txs.forEach((t, i) => {
    const who = wrap(oneLine(t.counterparty_name), regular, size, cols.who - 6)
    const whoAcc = t.counterparty_account ? wrap(prettyNrb(t.counterparty_account), regular, 7, cols.who - 6) : []
    const title = wrap(
      [oneLine(t.title), t.bank_ref ? `ref. ${oneLine(t.bank_ref)}` : ''].filter(Boolean).join(' · '),
      regular,
      size,
      cols.title - 6,
    )
    const rows = Math.max(1, who.length + whoAcc.length, title.length)
    if (y - rows * lh < M + 20) {
      newPage()
      tableHead()
    }
    const top = y - size
    text(String(i + 1), x.lp, top, size, regular, grey)
    text(plDate(t.booking_date), x.date, top, size)
    who.forEach((l, k) => text(l, x.who, top - k * lh, size))
    whoAcc.forEach((l, k) => text(l, x.who, top - (who.length + k) * lh, 7, regular, grey))
    title.forEach((l, k) => text(l, x.title, top - k * lh, size))
    right(
      `${t.amount < 0 ? '-' : ''}${amountText(Math.abs(t.amount))}`,
      x.amountR,
      top,
      size,
      bold,
      t.amount < 0 ? ink : rgb(0.02, 0.47, 0.34),
    )
    if (withBalance && t.balance != null) right(amountText(t.balance), x.balanceR, top, size)
    y -= rows * lh + 3
    page.drawLine({ start: { x: M, y: y + 1.5 }, end: { x: A4[0] - M, y: y + 1.5 }, thickness: 0.3, color: line })
  })

  // Stopka na każdej stronie: uwaga + numer strony
  const pages = doc.getPages()
  const made = `Wygenerowano: ${stamp(p.generatedAt)}`
  pages.forEach((pg, i) => {
    page = pg
    text(STATEMENT_NOTE, M, M - 18, 7, regular, grey)
    text(made, M, M - 27, 7, regular, grey)
    right(`Strona ${i + 1} z ${pages.length}`, A4[0] - M, M - 27, 7, regular, grey)
  })
  return doc.save()
}
