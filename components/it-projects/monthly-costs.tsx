'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { money } from '@/components/invoicing/invoice-payments-panel'
import { Button } from '@/components/ui/button'
import { APP_LOCALE } from '@/lib/country'
import { shiftMonth } from '@/lib/it-projects/core'
import { changePercent, costMatrix, lastMonths, type MonthlyCost } from '@/lib/it-projects/monthly-core'
import { todayInCountry } from '@/lib/today'

const shortMonth = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString(APP_LOCALE, { month: 'short', year: '2-digit' })

/** „Koszty miesięczne” pod listą projektów: ile kosztują usługi każdego projektu albo portalu miesiąc po miesiącu. */
export function MonthlyCosts({ costs }: { costs: MonthlyCost[] }) {
  const now = todayInCountry().slice(0, 7)
  const [last, setLast] = useState(now)
  const [count, setCount] = useState<6 | 12>(6)
  const [by, setBy] = useState<'project' | 'portal'>('project')
  const months = useMemo(() => lastMonths(last, count), [last, count])
  const m = useMemo(() => costMatrix(costs, months, by), [costs, months, by])

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">Koszty miesięczne</h3>
          <p className="text-xs text-muted-foreground">
            Koszty usług z kart projektów (serwery, domeny, tokeny), w złotych. Bieżący miesiąc jeszcze rośnie.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Choice
            value={by}
            onChange={setBy}
            options={[
              ['project', 'Projekty'],
              ['portal', 'Portale'],
            ]}
          />
          <Choice
            value={count}
            onChange={setCount}
            options={[
              [6, '6 miesięcy'],
              [12, '12 miesięcy'],
            ]}
          />
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Wcześniejsze miesiące"
            onClick={() => setLast(x => shiftMonth(x, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label="Późniejsze miesiące"
            disabled={last >= now}
            onClick={() => setLast(x => shiftMonth(x, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {m.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">W tych miesiącach nie ma kosztów.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm" aria-label="Koszty miesięczne">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{by === 'project' ? 'Projekt' : 'Portal'}</th>
                {months.map(x => (
                  <th key={x} className="whitespace-nowrap px-3 py-2 text-right font-medium">
                    {shortMonth(x)}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Razem</th>
              </tr>
            </thead>
            <tbody>
              {m.rows.map(r => (
                <tr key={r.key} className="border-t">
                  <td className="px-3 py-2">
                    {r.project_id ? (
                      <Link href={`/invoices/projects/${r.project_id}`} className="font-medium hover:underline">
                        {r.label}
                      </Link>
                    ) : (
                      r.label
                    )}
                  </td>
                  {r.values.map((v, i) => (
                    <td key={months[i]} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {v === null ? <span className="text-muted-foreground">—</span> : money(v)}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/40 font-semibold">
                <td className="px-3 py-2">Razem</td>
                {m.totals.map((v, i) => {
                  // Bieżący miesiąc jest niepełny, więc go nie porównujemy
                  const change = months[i] === now ? null : changePercent(v, m.totals[i - 1])
                  return (
                    <td key={months[i]} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {money(v)}
                      {change !== null && (
                        <div
                          className="text-xs font-normal text-muted-foreground"
                          title="Zmiana do poprzedniego miesiąca"
                        >
                          {change > 0 ? '+' : ''}
                          {change}%
                        </div>
                      )}
                    </td>
                  )
                })}
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(m.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {m.missing > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">bez {m.missing} kwot, czekają na kurs</p>
      )}
    </section>
  )
}

function Choice<T extends string | number>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (v: T) => void
  options: [T, string][]
}) {
  return (
    <div className="flex rounded-md border p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          className={`rounded px-2 py-1 text-xs ${v === value ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
