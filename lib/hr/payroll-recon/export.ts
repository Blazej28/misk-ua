/**
 * Rozliczenie wypłat → arkusz Excel (jeden arkusz: osoba, pod nią listy z dopasowanymi wypłatami
 * i wypłaty bez listy) oraz pismo „Wezwanie do zwrotu” (HTML do druku). Czyste funkcje.
 */

import type { XCell } from '@/lib/export/xlsx-write'
import type { ReconPersonResult, ReconTotals } from './core'
import { fmtDate, fmtPeriod, fmtMoney, PR, type MarkStatus } from './texts'

export const RECON_WIDTHS = [30, 26, 11, 11, 14, 14, 14, 14, 18, 50]

export function reconSheetRows(
  people: ReconPersonResult[],
  totals: ReconTotals,
  heading: string,
  marks: Map<string, MarkStatus> = new Map(),
): XCell[][] {
  const b = (v: string | number) => ({ v, bold: true })
  const rows: XCell[][] = [
    [b(`${PR.title} – ${heading}`)],
    [],
    [
      b(PR.person),
      b(PR.list),
      b(PR.period),
      b(PR.date),
      b(PR.due),
      b(PR.deductions),
      b(PR.net),
      b(PR.paid),
      b(PR.diff),
      b(`${PR.status} / ${PR.paid.toLowerCase()}`),
    ],
  ]
  for (const p of people) {
    const m = marks.get(p.key)
    rows.push([b(p.name), '', '', '', b(p.due), b(p.deductions), b(p.net), b(p.paid), b(p.diff), m ? PR.mark[m] : ''])
    for (const l of p.lists)
      rows.push([
        '',
        l.label,
        fmtPeriod(l.period),
        fmtDate(l.date),
        l.due,
        l.deductions,
        l.net,
        l.paid,
        l.diff,
        l.payments.map(x => `${fmtDate(x.date)} ${fmtMoney(x.amount)} (${PR.how_[x.how]})`).join('; '),
      ])
    for (const u of p.unassigned)
      rows.push([
        '',
        `${PR.unassignedHead}: ${PR.reason(u.reason, u.period)}`,
        u.period ? fmtPeriod(u.period) : '',
        fmtDate(u.date),
        '',
        '',
        '',
        u.amount,
        u.amount,
        `${u.source}: ${u.title}`,
      ])
  }
  rows.push([])
  rows.push([b(PR.xlsx.total), '', '', '', '', '', '', '', '', ''])
  rows.push([PR.totalsOver, `${totals.overpaidPeople}`, '', '', '', '', '', '', totals.overpaid])
  rows.push([PR.totalsUnder, `${totals.underpaidPeople}`, '', '', '', '', '', '', totals.underpaid])
  return rows
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface LetterInput {
  person: ReconPersonResult
  company: { name: string; address?: string | null }
  place: string
  date: string
  account: string
  days: number
  consent: boolean
}

/** Pismo „Wezwanie do zwrotu nadpłaconego wynagrodzenia” (A4) z zestawieniem list z różnicą. */
export function demandLetterHtml(x: LetterInput): string {
  const L = PR.letter
  const amount = fmtMoney(x.person.diff)
  const lists = x.person.lists.filter(l => Math.abs(l.diff) >= 0.005)
  const tr = (cells: string[], bold = false) =>
    `<tr>${cells.map((c, i) => `<td style="${i > 1 ? 'text-align:right;' : ''}${bold ? 'font-weight:bold;' : ''}">${esc(c)}</td>`).join('')}</tr>`
  const rows = [
    ...lists.map(l => tr([l.label, fmtPeriod(l.period), fmtMoney(l.net), fmtMoney(l.paid), fmtMoney(l.diff)])),
    ...x.person.unassigned.map(u =>
      tr([
        `${L.unassigned}: ${PR.reason(u.reason, u.period)} (${fmtDate(u.date)})`,
        '',
        '',
        fmtMoney(u.amount),
        fmtMoney(u.amount),
      ]),
    ),
    tr([L.total, '', fmtMoney(x.person.net), fmtMoney(x.person.paid), amount], true),
  ].join('')
  return `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><title>${esc(L.heading)} – ${esc(x.person.name)}</title>
<style>@page{size:A4;margin:18mm}body{font-family:Arial,sans-serif;font-size:11pt;color:#000}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #999;padding:4px 6px;font-size:10pt}
th{background:#f2f2f2;text-align:left}.r{text-align:right}.sig{display:flex;justify-content:space-between;margin-top:56px}
.sig div{width:45%;border-top:1px solid #000;padding-top:4px;font-size:9pt;text-align:center}</style></head><body>
<div class="r">${esc(x.place)}, ${esc(fmtDate(x.date))}</div>
<p><b>${esc(x.company.name)}</b>${x.company.address ? `<br>${esc(x.company.address)}` : ''}</p>
<p style="margin-left:55%"><b>${esc(x.person.name)}</b></p>
<h2 style="text-align:center;font-size:14pt;margin:24px 0">${esc(L.heading)}</h2>
<p style="text-align:justify">${esc(L.body(x.person.name, amount, x.days, x.account))}</p>
<table><thead><tr>${L.tableHead.map((h, i) => `<th${i > 1 ? ' class="r"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
<div class="sig"><div>${esc(L.signEmployer)}</div><div style="visibility:hidden"></div></div>
${x.consent ? `<p style="margin-top:40px">${esc(L.consentText(amount))}</p><div class="sig"><div style="visibility:hidden"></div><div>${esc(L.signPerson)}</div></div>` : ''}
<script>window.onload=function(){setTimeout(function(){window.print()},200)}</script>
</body></html>`
}
