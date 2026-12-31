'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { aboutPln, missingTotal, type CzuwanieAlert } from '@/lib/czuwanie/core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { AskClientButton, MiskaFace } from './czuwanie-parts'

type Row = { company_id: string; name: string; alerts: CzuwanieAlert[] }
const FIRST = 3

/**
 * Panel księgowej → „MiSKa proponuje”: klienci, u których stały odbiorca nie ma jeszcze faktury sprzedaży albo jest
 * ich wyraźnie mniej niż zwykle. Jeden wiersz na klienta: komu i na ile, „Zapytaj klienta” (z podglądem wiadomości),
 * „Otwórz” przełącza firmę i otwiera Rozliczenie miesiąca.
 */
export function OfficeCzuwanie({ onOpen }: { onOpen: (companyId: string, href: string) => void }) {
  const [data, setData] = useState<{ month: string; companies: Row[] } | null>(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/office/czuwanie', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => !cancelled && setData(d && Array.isArray(d.companies) ? d : null))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  if (!data?.companies.length) return null
  // Najpierw klienci, u których brakuje najwięcej
  const rows = [...data.companies].sort((a, b) => missingTotal(b.alerts) - missingTotal(a.alerts))
  const shown = all ? rows : rows.slice(0, FIRST)
  const total = missingTotal(rows.flatMap(r => r.alerts))

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex items-center gap-3 bg-primary/[0.06] px-4 py-3 sm:px-5">
        <MiskaFace />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">
            <span>MiSKa proponuje</span> · <span>{monthLabelPl(`${data.month}-01`)}</span>
          </p>
          <h2 className="text-base font-semibold leading-snug sm:text-lg">Zapytać klientów o brakujące faktury?</h2>
        </div>
        {total >= 1 && (
          <p className="shrink-0 text-right leading-tight">
            <span className="block text-xs text-muted-foreground">razem ok.</span>
            <span className="font-bold tabular-nums sm:text-lg">{aboutPln(total)}</span>
          </p>
        )}
      </div>
      <div>
        <ul className="divide-y">
          {shown.map(c => (
            <li key={c.company_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate font-semibold" title={c.name} data-no-i18n>
                  {c.name}
                </p>
                <p className="truncate text-sm text-muted-foreground" title={c.alerts.map(a => a.name).join(', ')}>
                  <span>brakuje dla</span>:{' '}
                  <span data-no-i18n>
                    {c.alerts
                      .slice(0, 2)
                      .map(a => a.name)
                      .join(', ')}
                    {c.alerts.length > 2 && ` +${c.alerts.length - 2}`}
                  </span>
                </p>
              </div>
              {missingTotal(c.alerts) >= 1 && (
                <span className="font-semibold tabular-nums">~{aboutPln(missingTotal(c.alerts))}</span>
              )}
              <div className="flex items-center gap-1">
                <AskClientButton
                  companyId={c.company_id}
                  companyName={c.name}
                  month={data.month}
                  alerts={c.alerts}
                  variant="outline"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onOpen(c.company_id, `/rozliczenie?month=${data.month}`)}
                >
                  Otwórz
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {rows.length > FIRST && (
          <div className="border-t px-4 py-2 sm:px-5">
            <Button size="sm" variant="ghost" onClick={() => setAll(v => !v)}>
              {all ? 'Pokaż mniej' : `Pokaż pozostałych klientów (${rows.length - FIRST})`}
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}
