'use client'

import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { addDays, daysBetween, scheduleRange, type BudgetRow } from '@/lib/invoicing/project-budget-core'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'

const PALETTE = [
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#9333ea',
  '#0891b2',
  '#db2777',
  '#65a30d',
  '#ea580c',
  '#4f46e5',
  '#0d9488',
]
export const lineColor = (i: number) => PALETTE[i % PALETTE.length]

const TIMING_CLS: Record<string, string> = {
  late: 'bg-destructive/15 text-destructive',
  active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  planned: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  done: 'bg-muted text-muted-foreground',
}

export function TimingBadge({ timing }: { timing: string }) {
  if (timing === 'none' || !BUDGET_T.timing[timing]) return null
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium ${TIMING_CLS[timing] ?? ''}`}>
      {BUDGET_T.timing[timing]}
    </span>
  )
}

const fmt = (d: string) => `${Number(d.slice(8, 10))} ${BUDGET_T.monthsShort[Number(d.slice(5, 7)) - 1]}`

/** Harmonogram (wykres Gantta): paski etapów na osi czasu, wypełnienie = zaawansowanie, linia „Dziś”. */
export function BudgetGantt({
  rows,
  project,
  today,
}: {
  rows: BudgetRow[]
  project: { start_date?: string | null; end_date?: string | null }
  today: string
}) {
  const dated = rows.filter(r => r.start_date || r.end_date)
  const undated = rows.filter(r => !r.start_date && !r.end_date)
  const range0 = scheduleRange(dated, project)
  if (!range0 || !dated.length)
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {BUDGET_T.ganttEmpty}
      </p>
    )
  // Oś od początku pierwszego miesiąca do końca ostatniego
  const from = range0.from.slice(0, 8) + '01'
  const lastMonth = new Date(Date.UTC(Number(range0.to.slice(0, 4)), Number(range0.to.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10)
  const to = lastMonth
  const span = Math.max(1, daysBetween(from, to) + 1)
  const pos = (d: string) => (Math.min(Math.max(daysBetween(from, d), 0), span) / span) * 100
  const months: { start: string; label: string }[] = []
  for (let d = from; d <= to;) {
    months.push({ start: d, label: `${BUDGET_T.monthsShort[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}` })
    const y = Number(d.slice(0, 4))
    const m = Number(d.slice(5, 7))
    d = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`
  }
  const todayIn = today >= from && today <= to

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border">
        <div className="min-w-[720px]">
          <div className="flex border-b bg-muted/40 text-xs text-muted-foreground">
            <div className="w-56 shrink-0 px-3 py-2 font-medium">{BUDGET_T.colName}</div>
            <div className="relative flex-1">
              {months.map(m => (
                <div
                  key={m.start}
                  className="absolute top-0 h-full border-l px-1 py-2"
                  style={{ left: `${pos(m.start)}%` }}
                >
                  {m.label}
                </div>
              ))}
            </div>
          </div>
          {dated.map(r => {
            const i = rows.indexOf(r)
            const s = r.start_date ?? r.end_date!
            const e = r.end_date ?? r.start_date!
            const left = pos(s)
            const width = Math.max(0.8, pos(addDays(e, 1)) - left)
            const color = r.over || r.timing === 'late' ? '#dc2626' : lineColor(i)
            return (
              <div key={r.id} className="flex border-b last:border-b-0">
                <div className="w-56 shrink-0 px-3 py-2 text-sm">
                  <div className="truncate font-medium" title={r.name}>
                    {r.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                    <span>
                      {fmt(s)} – {fmt(e)}
                    </span>
                    <TimingBadge timing={r.timing} />
                    {r.responsible && <span>· {r.responsible}</span>}
                  </div>
                </div>
                <div className="relative flex-1">
                  {months.map(m => (
                    <div
                      key={m.start}
                      className="absolute top-0 h-full border-l border-dashed border-muted"
                      style={{ left: `${pos(m.start)}%` }}
                    />
                  ))}
                  {todayIn && (
                    <div
                      className="absolute top-0 z-10 h-full w-px bg-destructive"
                      style={{ left: `${pos(today)}%` }}
                    />
                  )}
                  <div
                    className="absolute top-1/2 h-5 -translate-y-1/2 overflow-hidden rounded"
                    style={{
                      left: `${left}%`,
                      width: `${width}%`,
                      background: `${color}33`,
                      border: `1px solid ${color}`,
                    }}
                    title={`${r.name}: ${r.progress_pct ?? 0}%`}
                  >
                    <div
                      className="h-full"
                      style={{ width: `${Math.min(100, Number(r.progress_pct) || 0)}%`, background: color }}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {todayIn && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-3 w-px bg-destructive" /> {BUDGET_T.today}
          </span>
        )}
        <span>{BUDGET_T.fProgress}: ▮ / ▯</span>
        {undated.length > 0 && (
          <span>
            {BUDGET_T.noDates}: {undated.map(r => r.name).join(', ')}
          </span>
        )}
      </div>
    </div>
  )
}

/** Kalendarz miesiąca: w każdym dniu etapy, które wtedy trwają (▶ start, ■ koniec). */
export function BudgetCalendar({ rows, today }: { rows: BudgetRow[]; today: string }) {
  const dated = useMemo(() => rows.filter(r => r.start_date || r.end_date), [rows])
  const firstStart = scheduleRange(dated)?.from
  const initial = (today >= (firstStart ?? today) ? today : firstStart!).slice(0, 7)
  const [month, setMonth] = useState(initial)
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const first = `${month}-01`
  const dow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (string | null)[] = [
    ...Array(dow).fill(null),
    ...Array.from({ length: daysIn }, (_, i) => addDays(first, i)),
  ]
  while (cells.length % 7) cells.push(null)
  const shift = (k: number) => {
    const t = m - 1 + k
    const ny = y + Math.floor(t / 12)
    const nm = ((t % 12) + 12) % 12
    setMonth(`${ny}-${String(nm + 1).padStart(2, '0')}`)
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => shift(-1)} aria-label={BUDGET_T.prevMonth}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="font-medium capitalize">
          {BUDGET_T.months[m - 1]} {y}
        </div>
        <Button variant="ghost" size="sm" onClick={() => shift(1)} aria-label={BUDGET_T.nextMonth}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-lg border text-xs">
        {BUDGET_T.weekdays.map(w => (
          <div key={w} className="border-b bg-muted/40 px-2 py-1 text-center font-medium text-muted-foreground">
            {w}
          </div>
        ))}
        {cells.map((d, k) => {
          const active = d
            ? dated.filter(r => {
                const s = r.start_date ?? r.end_date!
                const e = r.end_date ?? r.start_date!
                return d >= s && d <= e
              })
            : []
          return (
            <div
              key={k}
              className={`min-h-[78px] border-b border-r p-1 ${d === today ? 'bg-primary/5' : ''} ${d ? '' : 'bg-muted/20'}`}
            >
              {d && (
                <div
                  className={`mb-0.5 text-right ${d === today ? 'font-bold text-primary' : 'text-muted-foreground'}`}
                >
                  {Number(d.slice(8))}
                </div>
              )}
              {active.slice(0, 3).map(r => {
                const i = rows.indexOf(r)
                const s = r.start_date ?? r.end_date
                const e = r.end_date ?? r.start_date
                return (
                  <div
                    key={r.id}
                    className="mb-0.5 truncate rounded px-1 text-[10px] leading-4 text-white"
                    style={{ background: r.timing === 'late' ? '#dc2626' : lineColor(i) }}
                    title={`${r.name} (${s} – ${e})`}
                  >
                    {d === s ? '▶ ' : ''}
                    {d === e ? '■ ' : ''}
                    {r.name}
                  </div>
                )
              })}
              {active.length > 3 && <div className="text-[10px] text-muted-foreground">+{active.length - 3}</div>}
            </div>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        ▶ {BUDGET_T.starts} · ■ {BUDGET_T.ends}
      </p>
    </div>
  )
}
