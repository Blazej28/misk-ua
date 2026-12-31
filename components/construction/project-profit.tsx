'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { AlertTriangle, CheckCircle2, OctagonAlert } from 'lucide-react'
import { profitability, type AlertItem, type CashflowPoint } from '@/lib/construction/core'
import { ALERT_T, PROFIT_T, fmtMoney } from '@/lib/construction/texts'

// Wykres (recharts) ładuje się dopiero, gdy sekcja jest na ekranie
const CashflowChart = dynamic(() => import('./project-cashflow-chart').then(m => ({ default: m.CashflowChart })), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-lg border bg-muted/30" />,
})

type P = ReturnType<typeof profitability>

/** Ostrzeżenia projektu nad tabelą budżetu (stała wysokość wierszy, bez skakania). */
export function ProjectAlerts({ alerts }: { alerts: AlertItem[] }) {
  if (!alerts.length) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0" /> {ALERT_T.allGood}
      </div>
    )
  }
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
      <p className="text-sm font-semibold">{ALERT_T.title}</p>
      {alerts.map(a => {
        const Icon = a.level === 'danger' ? OctagonAlert : AlertTriangle
        return (
          <p
            key={a.key}
            className={`flex items-start gap-2 text-sm ${a.level === 'danger' ? 'text-destructive' : 'text-amber-800 dark:text-amber-300'}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" /> {a.text}
          </p>
        )
      })}
    </div>
  )
}

const pct = (v: number | null | undefined) =>
  v == null ? '—' : `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`

/**
 * Kalkulator opłacalności (plan, prognoza i własny wariant: zmiana ceny sprzedaży, kosztów, koszt finansowania)
 * oraz cashflow projektu: plan i rzeczywistość narastająco.
 */
export function ProjectProfit({
  profit,
  cashflow,
  cash,
}: {
  profit: { plan: P; forecast: P; months: number | null }
  cashflow: CashflowPoint[]
  cash: { now: number; costsToCome: number; revenueToCome: number; end: number } | null
}) {
  const [rev, setRev] = useState(0)
  const [cost, setCost] = useState(0)
  const [fin, setFin] = useState('')
  const finN = Number(fin.replace(/\s/g, '').replace(',', '.')) || 0
  const whatIf = useMemo(() => {
    const base = profit.forecast
    if (base.revenue == null) return null
    return profitability(base.revenue * (1 + rev / 100), base.cost * (1 + cost / 100), finN, profit.months)
  }, [profit, rev, cost, finN])
  const cols: [string, P | null][] = [
    [PROFIT_T.colPlan, profit.plan],
    [PROFIT_T.colForecast, profit.forecast],
    [PROFIT_T.colWhatIf, whatIf],
  ]
  const rowsDef: [string, (p: P) => string, (p: P) => boolean][] = [
    [PROFIT_T.revenue, p => (p.revenue == null ? '—' : fmtMoney(p.revenue)), () => false],
    [PROFIT_T.cost, p => fmtMoney(p.cost), () => false],
    [PROFIT_T.profit, p => (p.profit == null ? '—' : fmtMoney(p.profit)), p => (p.profit ?? 0) < 0],
    [PROFIT_T.margin, p => pct(p.margin), p => (p.margin ?? 0) < 0],
    [PROFIT_T.roi, p => pct(p.roi), p => (p.roi ?? 0) < 0],
    [PROFIT_T.roiYear, p => pct(p.roiYear), p => (p.roiYear ?? 0) < 0],
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3 rounded-lg border p-3">
        <div>
          <h3 className="font-semibold">{PROFIT_T.title}</h3>
          <p className="text-xs text-muted-foreground">
            {PROFIT_T.intro}
            {profit.months ? ` (${PROFIT_T.months(profit.months)})` : ''}
          </p>
        </div>
        {profit.plan.revenue == null ? (
          <p className="text-sm text-muted-foreground">{PROFIT_T.noRevenue}</p>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th />
                  {cols.map(([h]) => (
                    <th key={h} className="px-2 py-1 text-right font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowsDef.map(([label, val, bad]) => (
                  <tr key={label} className="border-t">
                    <td className="py-1.5 pr-2 text-muted-foreground">{label}</td>
                    {cols.map(([h, p]) => (
                      <td
                        key={h}
                        className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${p && bad(p) ? 'font-medium text-destructive' : ''}`}
                      >
                        {p ? val(p) : '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">
                  {PROFIT_T.revenueChange}:{' '}
                  <b className="tabular-nums">
                    {rev > 0 ? '+' : ''}
                    {rev}%
                  </b>
                </span>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={rev}
                  onChange={e => setRev(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">
                  {PROFIT_T.costChange}:{' '}
                  <b className="tabular-nums">
                    {cost > 0 ? '+' : ''}
                    {cost}%
                  </b>
                </span>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={cost}
                  onChange={e => setCost(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground">{PROFIT_T.financing}</span>
                <input
                  inputMode="decimal"
                  value={fin}
                  onChange={e => setFin(e.target.value)}
                  className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                  placeholder="0"
                />
              </label>
            </div>
          </>
        )}
      </div>
      <div className="space-y-2 rounded-lg border p-3">
        <div>
          <h3 className="font-semibold">{PROFIT_T.cashflowTitle}</h3>
          <p className="text-xs text-muted-foreground">{PROFIT_T.cashflowHint}</p>
        </div>
        {cashflow.length ? (
          <CashflowChart data={cashflow} />
        ) : (
          <p className="text-sm text-muted-foreground">{PROFIT_T.cfEmpty}</p>
        )}
        {cash && cash.end < 0 && (
          <p className="text-xs font-medium text-destructive">{ALERT_T.cash_gap(fmtMoney(-cash.end))}</p>
        )}
      </div>
    </div>
  )
}
