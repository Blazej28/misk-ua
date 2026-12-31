'use client'

import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CashflowPoint } from '@/lib/construction/core'
import { PROFIT_T, fmtMoney } from '@/lib/construction/texts'

const short = (n: number) => (Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)))
const label = (m: string) => `${m.slice(5, 7)}.${m.slice(2, 4)}`

/** Cashflow projektu narastająco: plan (linia przerywana) i rzeczywistość (linia ciągła). */
export function CashflowChart({ data }: { data: CashflowPoint[] }) {
  const rows = data.map(p => ({ ...p, label: label(p.month) }))
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ left: 0, right: 12, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" fontSize={11} />
          <YAxis tickFormatter={short} fontSize={11} width={48} />
          <Tooltip formatter={(v: number) => fmtMoney(v)} />
          <Legend />
          <ReferenceLine y={0} stroke="currentColor" strokeOpacity={0.4} />
          <Line
            type="monotone"
            dataKey="plan"
            name={PROFIT_T.cfPlan}
            stroke="#6366f1"
            strokeDasharray="6 4"
            dot={false}
            strokeWidth={2}
          />
          <Line
            type="monotone"
            dataKey="actual"
            name={PROFIT_T.cfActual}
            stroke="#f59e0b"
            dot={false}
            strokeWidth={2}
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
