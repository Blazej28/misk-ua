'use client'

import { APP_LOCALE } from '@/lib/country'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

/** Wykresy z Zestawień (Panel klienta → Zestawienia), wydzielone, żeby recharts ładował się tylko na zakładkach z wykresami. */

const money = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const short = (n: number) =>
  Math.abs(n) >= 1000
    ? `${(n / 1000).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 })} tys.`
    : n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 0 })

function ChartTip({
  active,
  payload,
  label,
  labels,
}: {
  active?: boolean
  payload?: { name: string; value: number; color: string; dataKey: string }[]
  label?: string
  labels?: Record<string, string>
}) {
  if (!active || !payload?.length) return null
  const total = payload.reduce((s, p) => s + Number(p.value || 0), 0)
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map(p => (
        <p key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
          <span className="text-muted-foreground">{labels?.[p.dataKey] ?? p.name}:</span>
          <span className="ml-auto tabular-nums">{money(Number(p.value))}</span>
        </p>
      ))}
      {payload.length > 1 && (
        <p className="mt-1 flex justify-between border-t pt-1 font-medium">
          <span>Razem</span>
          <span className="tabular-nums">{money(total)}</span>
        </p>
      )}
    </div>
  )
}

export interface ExpenseBar {
  id: string
  color: string
  name: string
  net: number
}

/** „Na co idą pieniądze”: kategorie / zakresy netto; kliknięcie słupka otwiera szczegóły. */
export function ExpenseBarChart({ data, onPick }: { data: ExpenseBar[]; onPick: (d: ExpenseBar) => void }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ left: 4, right: 16, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" className="stroke-border" />
        <XAxis
          type="number"
          tickFormatter={short}
          tick={{ fontSize: 11 }}
          className="fill-muted-foreground"
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="name"
          width={120}
          tick={{ fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          interval={0}
        />
        <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTip labels={{ net: 'Netto' }} />} />
        <Bar
          dataKey="net"
          name="Netto"
          fill="var(--chart-1)"
          radius={[0, 4, 4, 0]}
          barSize={18}
          isAnimationActive={false}
          className="cursor-pointer"
          onClick={(d: { payload?: ExpenseBar }) => d?.payload && onPick(d.payload)}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Koszty ogólne w miesiącach: stałe i jednorazowe. */
export function OverheadBarChart({ data }: { data: { name: string; fixed: number; oneTime: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
        <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={short} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
        <Tooltip
          cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
          content={<ChartTip labels={{ fixed: 'Koszty stałe', oneTime: 'Jednorazowe' }} />}
        />
        <Bar
          dataKey="fixed"
          stackId="a"
          name="Koszty stałe"
          fill="var(--chart-1)"
          stroke="var(--card)"
          strokeWidth={1}
          isAnimationActive={false}
        />
        <Bar
          dataKey="oneTime"
          stackId="a"
          name="Jednorazowe"
          fill="var(--chart-2)"
          stroke="var(--card)"
          strokeWidth={1}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}
