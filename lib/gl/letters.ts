/**
 * Pisma z rozrachunków po ukraińsku: акт звіряння, вимога про оплату, розрахунок процентів (ст. 625 ЦКУ).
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
/** IBAN w grupach po 4 znaki. */
const prettyAcc = (a: string) => a.replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ')

const page = (
  title: string,
  body: string,
) => `<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>${esc(title)}</title>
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
<div class="row"><div class="box"><b>${esc(from.name)}</b><br>${esc(from.address ?? '')}<br>${from.nip ? `Код ${esc(from.nip)}` : ''}</div>
<div class="box" style="text-align:right">${esc(place)}${place ? ', ' : ''}${d(date)}</div></div>
<div class="row" style="margin-top:20px"><div class="box"></div><div class="box"><b>${esc(to.name)}</b><br>${esc(to.address ?? '')}<br>${to.nip ? `Код ${esc(to.nip)}` : ''}</div></div>`

const docTable = (items: SettlementItem[], withOverdue = false) => {
  const sum = round2(items.reduce((s, i) => s + i.remaining, 0))
  return `<table><thead><tr><th>Документ</th><th>Дата</th><th>Строк оплати</th>${withOverdue ? '<th class="n">Днів прострочення</th>' : ''}<th class="n">Початкова сума</th><th class="n">До сплати</th></tr></thead><tbody>
${items.map(i => `<tr><td>${esc(i.doc || 'переплата / аванс')}</td><td>${d(i.docDate)}</td><td>${d(i.dueDate)}</td>${withOverdue ? `<td class="n">${i.daysOverdue || ''}</td>` : ''}<td class="n">${pln(i.original)}</td><td class="n">${pln(i.remaining)}</td></tr>`).join('')}
</tbody><tfoot><tr><td colspan="${withOverdue ? 5 : 4}">Разом</td><td class="n">${pln(sum)}</td></tr></tfoot></table>`
}

/** Акт звіряння (інвентаризація розрахунків, ст. 10 Закону про бухгалтерський облік) z odcinkiem zwrotnym. */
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
<h1>Акт звіряння взаємних розрахунків${p.number ? ` № ${esc(p.number)}` : ''}</h1>
<p>У зв’язку з інвентаризацією розрахунків (ст. 10 Закону України «Про бухгалтерський облік та фінансову звітність в Україні») просимо підтвердити сальдо станом на <b>${d(p.onDate)}</b>. За даними нашого обліку:</p>
${rec.length ? `<p><b>Ваша заборгованість перед нами: ${pln(sr)} грн</b></p>${docTable(rec)}` : ''}
${pay.length ? `<p><b>Наша заборгованість перед вами: ${pln(sp)} грн</b></p>${docTable(pay)}` : ''}
<p>Підсумкове сальдо: <b>${net >= 0 ? `${pln(net)} грн на нашу користь` : `${pln(-net)} грн на вашу користь`}</b>.</p>
<p>Просимо повернути підписаний відривний талон протягом ${p.replyDays ?? 14} днів. У разі розбіжностей просимо їх зазначити.</p>
<div class="sign"><div></div><div>підпис і печатка</div></div>
<div class="cut"><b>Відривний талон — підтвердження сальдо${p.number ? ` № ${esc(p.number)}` : ''}</b> для: ${esc(p.from.name)}</div>
<p>Підтверджуємо сальдо станом на ${d(p.onDate)} у сумі ${pln(Math.abs(net))} грн ${net >= 0 ? 'на вашу користь' : 'на нашу користь'}. ☐</p>
<p>Сальдо не підтверджуємо. За даними нашого обліку сальдо становить …………………… грн. Причина розбіжності: …………………………………………… ☐</p>
<div class="sign"><div>дата</div><div>підпис і печатка (${esc(p.to.name)})</div></div>`
  return page(`Акт звіряння ${p.to.name}`, body)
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
<h1>${p.final ? 'Остаточна досудова вимога про оплату' : 'Вимога про оплату'}</h1>
<p>Вимагаємо сплатити <b>${pln(sum)} грн</b> за наведеними нижче документами, строк оплати яких минув:</p>
${docTable(p.items, true)}
${p.interest && p.interest.total > 0 ? `<p>Також вимагаємо сплатити проценти за прострочення (${pln(p.interest.ratePct)}% річних, ст. 625 Цивільного кодексу України), нараховані до ${d(p.date)}, у сумі <b>${pln(p.interest.total)} грн</b>, а також подальші проценти до дня оплати.</p>` : ''}
<p>Просимо сплатити борг до <b>${d(deadline.toISOString().slice(0, 10))}</b>${p.account ? ` на рахунок <b>${esc(prettyAcc(p.account))}</b>` : ''}.</p>
${p.final ? '<p>Якщо борг не буде сплачено в цей строк, ми звернемося до суду, а судові витрати буде покладено на вас.</p>' : '<p>Якщо ви вже сплатили борг, вважайте цю вимогу неактуальною.</p>'}
<div class="sign"><div></div><div>підпис</div></div>`
  return page(`Вимога про оплату ${p.to.name}`, body)
}

/** Розрахунок процентів за прострочення (3% річних, ст. 625 ЦКУ; без ПДВ – п. 188.1 ПКУ). */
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
<h1>Розрахунок процентів за прострочення № ${esc(p.number)}</h1>
<p>На підставі ст. 625 Цивільного кодексу України нараховуємо вам проценти за прострочення оплати (${pln(p.ratePct)}% річних):</p>
<table><thead><tr><th>Документ</th><th>Строк оплати</th><th>Сплачено</th><th class="n">Сума</th><th class="n">Днів</th><th class="n">Проценти</th></tr></thead><tbody>
${p.rows.map(r => `<tr><td>${esc(r.doc)}</td><td>${d(r.dueDate)}</td><td>${r.paidDate ? d(r.paidDate) : 'не сплачено (до ' + d(p.date) + ')'}</td><td class="n">${pln(r.amount)}</td><td class="n">${r.days}</td><td class="n">${pln(r.interest)}</td></tr>`).join('')}
</tbody><tfoot><tr><td colspan="5">Разом проценти</td><td class="n">${pln(total)}</td></tr></tfoot></table>
<p>Просимо сплатити <b>${pln(total)} грн</b> до <b>${d(deadline.toISOString().slice(0, 10))}</b>${p.account ? ` на рахунок <b>${esc(prettyAcc(p.account))}</b>` : ''}.</p>
<p class="muted">Проценти за прострочення не включаються до бази оподаткування ПДВ (п. 188.1 Податкового кодексу України).</p>
<div class="sign"><div></div><div>підпис</div></div>`
  return page(`Розрахунок процентів ${p.number}`, body)
}
