'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { money } from './invoice-payments-panel'
import { lineColor } from './project-budget-schedule'
import { sCurve, type BudgetRow, type CostEntry } from '@/lib/invoicing/project-budget-core'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'

const short = (n: number) => (Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)))
const fmtDate = (d: string) =>
  `${Number(d.slice(8, 10))} ${BUDGET_T.monthsShort[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`

/** Wykresy budżetu: plan / wykonanie / prognoza w pozycjach, krzywa S i struktura planu. */
export function BudgetCharts({
  rows,
  entries,
  project,
  today,
}: {
  rows: BudgetRow[]
  entries: CostEntry[]
  project: { start_date?: string | null; end_date?: string | null }
  today: string
}) {
  if (!rows.length)
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {BUDGET_T.chartEmpty}
      </p>
    )
  const bars = rows.map(r => ({
    name: r.name.length > 22 ? r.name.slice(0, 21) + '…' : r.name,
    full: r.name,
    plan: r.planned_amount,
    actual: r.actual,
    forecast: r.forecast,
  }))
  const curve = sCurve(rows, entries, project, today).map(p => ({ ...p, label: fmtDate(p.date) }))
  const share = rows
    .filter(r => r.planned_amount > 0)
    .map(r => ({ name: r.name, value: r.planned_amount, i: rows.indexOf(r) }))

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-lg border p-3 lg:col-span-2">
        <p className="mb-2 text-sm font-medium">{BUDGET_T.chartPlanActual}</p>
        <div style={{ height: Math.max(220, rows.length * 34 + 60) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" tickFormatter={short} fontSize={11} />
              <YAxis type="category" dataKey="name" width={150} fontSize={11} />
              <Tooltip formatter={(v: number) => money(v)} labelFormatter={(_l, p) => p?.[0]?.payload?.full ?? ''} />
              <Legend />
              <Bar dataKey="plan" name={BUDGET_T.colPlan} fill="#94a3b8" />
              <Bar dataKey="actual" name={BUDGET_T.colActual} fill="#2563eb" />
              <Bar dataKey="forecast" name={BUDGET_T.colForecast} fill="#f59e0b" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="rounded-lg border p-3">
        <p className="text-sm font-medium">{BUDGET_T.chartSCurve}</p>
        <p className="mb-2 text-xs text-muted-foreground">{BUDGET_T.chartSCurveHint}</p>
        <div className="h-64">
          {curve.length > 1 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve} margin={{ right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="label" fontSize={11} minTickGap={24} />
                <YAxis tickFormatter={short} fontSize={11} />
                <Tooltip formatter={(v: number) => money(v)} />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="plan"
                  name={BUDGET_T.sPlan}
                  stroke="#94a3b8"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  name={BUDGET_T.sActual}
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">{BUDGET_T.ganttEmpty}</p>
          )}
        </div>
      </div>
      <div className="rounded-lg border p-3">
        <p className="mb-2 text-sm font-medium">{BUDGET_T.chartShare}</p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={share} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={1}>
                {share.map(s => (
                  <Cell key={s.name + s.i} fill={lineColor(s.i)} />
                ))}
              </Pie>
              <Tooltip formatter={(v: number) => money(v)} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
