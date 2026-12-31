/**
 * Pisma z rozrachunków: potwierdzenie salda, wezwanie do zapłaty, nota odsetkowa.
 * Zwracają gotowy HTML do wydruku / zapisu PDF z przeglądarki. Bez importów serwerowych.
 */

import { APP_LOCALE } from '@/lib/country'
import type { InterestRow, SettlementItem } from './settlements'
import { round2 } from '@/lib/utils'

export interface LetterParty {
  name: string
  nip?: string | null
  address?: string | null
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const pln = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('.') : '')
const prettyAcc = (a: string) =>
  a.replace(/\s/g, '').replace(/^(\d{2})(\d{4})(\d{4})(\d{4})(\d{4})(\d{4})(\d{4})$/, '$1 $2 $3 $4 $5 $6 $7')

const page = (
  title: string,
  body: string,
) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111;margin:32px auto;max-width:760px;line-height:1.45}
h1{font-size:18px;text-align:center;margin:24px 0 16px}
table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #999;padding:4px 6px;text-align:left}
td.n,th.n{text-align:right;white-space:nowrap}tfoot td{font-weight:bold}
.row{display:flex;justify-content:space-between;gap:24px}.box{flex:1}.muted{color:#555}.sign{margin-top:56px;display:flex;justify-content:space-between}
.sign div{width:40%;border-top:1px dotted #333;text-align:center;padding-top:4px;font-size:11px}
.cut{border-top:1px dashed #333;margin:32px 0 8px;padding-top:8px}
@media print{body{margin:0}}
</style></head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),200)</script></body></html>`

const header = (from: LetterParty, to: LetterParty, place: string, date: string) => `
<div class="row"><div class="box"><b>${esc(from.name)}</b><br>${esc(from.address ?? '')}<br>${from.nip ? `NIP ${esc(from.nip)}` : ''}</div>
<div class="box" style="text-align:right">${esc(place)}${place ? ', ' : ''}${d(date)}</div></div>
<div class="row" style="margin-top:20px"><div class="box"></div><div class="box"><b>${esc(to.name)}</b><br>${esc(to.address ?? '')}<br>${to.nip ? `NIP ${esc(to.nip)}` : ''}</div></div>`

const docTable = (items: SettlementItem[], withOverdue = false) => {
  const sum = round2(items.reduce((s, i) => s + i.remaining, 0))
  return `<table><thead><tr><th>Dokument</th><th>Data</th><th>Termin</th>${withOverdue ? '<th class="n">Dni po terminie</th>' : ''}<th class="n">Kwota pierwotna</th><th class="n">Do zapłaty</th></tr></thead><tbody>
${items.map(i => `<tr><td>${esc(i.doc || 'nadpłata / zaliczka')}</td><td>${d(i.docDate)}</td><td>${d(i.dueDate)}</td>${withOverdue ? `<td class="n">${i.daysOverdue || ''}</td>` : ''}<td class="n">${pln(i.original)}</td><td class="n">${pln(i.remaining)}</td></tr>`).join('')}
</tbody><tfoot><tr><td colspan="${withOverdue ? 5 : 4}">Razem</td><td class="n">${pln(sum)}</td></tr></tfoot></table>`
}

/** Potwierdzenie salda (art. 26 ust. 1 pkt 2 ustawy o rachunkowości) z odcinkiem zwrotnym. */
export function balanceConfirmationHtml(p: {
  from: LetterParty
  to: LetterParty
  place: string
  date: string
  onDate: string
  number?: string
  items: SettlementItem[]
  account?: string | null
  replyDays?: number
}) {
  const rec = p.items.filter(i => i.direction === 1)
  const pay = p.items.filter(i => i.direction === -1)
  const sr = round2(rec.reduce((s, i) => s + i.remaining, 0))
  const sp = round2(pay.reduce((s, i) => s + i.remaining, 0))
  const net = round2(sr - sp)
  const body = `${header(p.from, p.to, p.place, p.date)}
<h1>Potwierdzenie salda${p.number ? ` nr ${esc(p.number)}` : ''}</h1>
<p>W związku z inwentaryzacją rozrachunków (art. 26 ust. 1 pkt 2 ustawy o rachunkowości) prosimy o potwierdzenie salda na dzień <b>${d(p.onDate)}</b>. Według naszych ksiąg:</p>
${rec.length ? `<p><b>Państwa zobowiązania wobec nas (nasze należności): ${pln(sr)} грн</b></p>${docTable(rec)}` : ''}
${pay.length ? `<p><b>Nasze zobowiązania wobec Państwa: ${pln(sp)} грн</b></p>${docTable(pay)}` : ''}
<p>Saldo per saldo: <b>${net >= 0 ? `${pln(net)} грн na naszą korzyść` : `${pln(-net)} грн na Państwa korzyść`}</b>.</p>
<p>Prosimy o odesłanie podpisanego odcinka w ciągu ${p.replyDays ?? 14} dni. W razie niezgodności prosimy o wskazanie różnic.</p>
<div class="sign"><div></div><div>podpis i pieczęć</div></div>
<div class="cut"><b>Odcinek zwrotny — potwierdzenie salda${p.number ? ` nr ${esc(p.number)}` : ''}</b> dla: ${esc(p.from.name)}</div>
<p>Potwierdzamy zgodność salda na dzień ${d(p.onDate)} w kwocie ${pln(Math.abs(net))} грн ${net >= 0 ? 'na Państwa korzyść' : 'na naszą korzyść'}. ☐</p>
<p>Nie potwierdzamy salda. Według naszych ksiąg saldo wynosi …………………… грн. Różnica wynika z: …………………………………………… ☐</p>
<div class="sign"><div>data</div><div>podpis i pieczęć (${esc(p.to.name)})</div></div>`
  return page(`Potwierdzenie salda ${p.to.name}`, body)
}

/** Wezwanie do zapłaty przeterminowanych należności (opcjonalnie z odsetkami na dzień wezwania). */
export function paymentDemandHtml(p: {
  from: LetterParty
  to: LetterParty
  place: string
  date: string
  items: SettlementItem[]
  deadlineDays: number
  account?: string | null
  interest?: { ratePct: number; total: number } | null
  final?: boolean
}) {
  const sum = round2(p.items.reduce((s, i) => s + i.remaining, 0))
  const deadline = new Date(p.date + 'T12:00:00Z')
  deadline.setUTCDate(deadline.getUTCDate() + p.deadlineDays)
  const body = `${header(p.from, p.to, p.place, p.date)}
<h1>${p.final ? 'Ostateczne przedsądowe wezwanie do zapłaty' : 'Wezwanie do zapłaty'}</h1>
<p>Wzywamy do zapłaty kwoty <b>${pln(sum)} грн</b> z tytułu niżej wymienionych, wymagalnych dokumentów:</p>
${docTable(p.items, true)}
${p.interest && p.interest.total > 0 ? `<p>Ponadto wzywamy do zapłaty odsetek ustawowych za opóźnienie w transakcjach handlowych (${pln(p.interest.ratePct)}% w skali roku) naliczonych do dnia ${d(p.date)} w kwocie <b>${pln(p.interest.total)} грн</b>, a także dalszych odsetek do dnia zapłaty.</p>` : ''}
<p>Należność prosimy uregulować w terminie do <b>${d(deadline.toISOString().slice(0, 10))}</b>${p.account ? ` na rachunek <b>${esc(prettyAcc(p.account))}</b>` : ''}.</p>
${p.final ? '<p>Brak zapłaty w wyznaczonym terminie spowoduje skierowanie sprawy na drogę postępowania sądowego, co narazi Państwa na dodatkowe koszty.</p>' : '<p>Jeżeli należność została już uregulowana, prosimy uznać wezwanie za bezprzedmiotowe.</p>'}
<div class="sign"><div></div><div>podpis</div></div>`
  return page(`Wezwanie do zapłaty ${p.to.name}`, body)
}

/** Nota odsetkowa (dokument księgowy, nie faktura VAT; odsetki nie podlegają VAT). */
export function interestNoteHtml(p: {
  from: LetterParty
  to: LetterParty
  place: string
  date: string
  number: string
  rows: InterestRow[]
  ratePct: number
  deadlineDays: number
  account?: string | null
}) {
  const total = round2(p.rows.reduce((s, r) => s + r.interest, 0))
  const deadline = new Date(p.date + 'T12:00:00Z')
  deadline.setUTCDate(deadline.getUTCDate() + p.deadlineDays)
  const body = `${header(p.from, p.to, p.place, p.date)}
<h1>Nota odsetkowa nr ${esc(p.number)}</h1>
<p>Na podstawie art. 7 ustawy o przeciwdziałaniu nadmiernym opóźnieniom w transakcjach handlowych obciążamy Państwa odsetkami za opóźnienie w zapłacie (stopa ${pln(p.ratePct)}% w skali roku):</p>
<table><thead><tr><th>Dokument</th><th>Termin</th><th>Zapłacono</th><th class="n">Kwota</th><th class="n">Dni</th><th class="n">Odsetki</th></tr></thead><tbody>
${p.rows.map(r => `<tr><td>${esc(r.doc)}</td><td>${d(r.dueDate)}</td><td>${r.paidDate ? d(r.paidDate) : 'nie zapłacono (do ' + d(p.date) + ')'}</td><td class="n">${pln(r.amount)}</td><td class="n">${r.days}</td><td class="n">${pln(r.interest)}</td></tr>`).join('')}
</tbody><tfoot><tr><td colspan="5">Razem odsetki</td><td class="n">${pln(total)}</td></tr></tfoot></table>
<p>Kwotę <b>${pln(total)} грн</b> prosimy wpłacić do <b>${d(deadline.toISOString().slice(0, 10))}</b>${p.account ? ` na rachunek <b>${esc(prettyAcc(p.account))}</b>` : ''}.</p>
<p class="muted">Nota odsetkowa nie jest fakturą VAT — odsetki nie podlegają opodatkowaniu VAT.</p>
<div class="sign"><div></div><div>podpis</div></div>`
  return page(`Nota odsetkowa ${p.number}`, body)
}
