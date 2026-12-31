'use client'

import { useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MonthPoint } from '@/lib/investor/core'
import { INV_T } from '@/lib/investor/texts'
import { C, compact, money, monthShort } from './investor-ui'

/** Przychody i koszty (słupki) + wynik (linia) za 12 mies. Przełącznik „Wykres / Tabela” w stałym miejscu. */
export function MoneyChart({ months }: { months: MonthPoint[] }) {
  const [table, setTable] = useState(false)
  const data = months.map(m => ({ ...m, label: monthShort(m.month) }))
  const legend = [
    { k: 'revenue', label: INV_T.revenue, color: C.revenue, line: false },
    { k: 'costs', label: INV_T.costs, color: C.costs, line: false },
    { k: 'result', label: INV_T.result, color: C.result, line: true },
  ]
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-7 shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[11px] text-white/70 sm:gap-4 sm:text-xs">
          {legend.map(l => (
            <span key={l.k} className="inline-flex items-center gap-1.5">
              <span
                className={l.line ? 'h-0.5 w-4 rounded' : 'h-2.5 w-2.5 rounded-sm'}
                style={{ background: l.color }}
              />
              {l.label}
            </span>
          ))}
        </div>
        <div className="flex shrink-0 rounded-full border border-white/10 p-0.5 text-[11px]">
          {[false, true].map(v => (
            <button
              key={String(v)}
              type="button"
              onClick={() => setTable(v)}
              className={`h-6 w-14 rounded-full sm:w-16 ${table === v ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white/80'}`}
            >
              {v ? INV_T.tableView : INV_T.chartView}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 pt-2">
        {table ? (
          <div className="h-full overflow-y-auto pr-1">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 bg-[#0d0d20] text-white/50">
                <tr>
                  <th className="py-1 text-left font-medium" />
                  <th className="py-1 text-right font-medium">{INV_T.revenue}</th>
                  <th className="py-1 text-right font-medium">{INV_T.costs}</th>
                  <th className="py-1 text-right font-medium">{INV_T.result}</th>
                </tr>
              </thead>
              <tbody className="text-white/80">
                {data.map(d => (
                  <tr key={d.month} className="h-7 border-t border-white/5">
                    <td>{d.month}</td>
                    <td className="text-right">{money(d.revenue)}</td>
                    <td className="text-right">{money(d.costs)}</td>
                    <td className={`text-right ${d.result < 0 ? 'text-rose-300' : ''}`}>{money(d.result)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data}
              margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
              barGap={2}
              barCategoryGap="22%"
            >
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                interval={0}
              />
              <YAxis
                tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={48}
                tickFormatter={v => compact(Number(v))}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <div className="rounded-xl border border-white/15 bg-[#0d0d20]/95 px-3 py-2 text-xs text-white shadow-xl backdrop-blur">
                      <div className="mb-1 font-medium text-white/70">{label}</div>
                      {legend.map(l => {
                        const p = payload.find(x => x.dataKey === l.k)
                        return (
                          <div key={l.k} className="flex items-center justify-between gap-4 tabular-nums">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-sm" style={{ background: l.color }} />
                              {l.label}
                            </span>
                            <span>{money(Number(p?.value ?? 0))}</span>
                          </div>
                        )
                      })}
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="revenue" fill={C.revenue} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="costs" fill={C.costs} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Line
                dataKey="result"
                stroke={C.result}
                strokeWidth={2}
                dot={{ r: 4, fill: C.result, stroke: '#0b0b1a', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}
