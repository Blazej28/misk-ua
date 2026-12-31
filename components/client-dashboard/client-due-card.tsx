'use client'

import { CopyButton } from '@/components/ui/copy-button'
import { CheckCircle2, BanknoteIcon } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { monthLabelLower } from '@/lib/months'
import { pln, plDate, DUE_LABEL, left } from '@/components/client-dashboard/client-dashboard-model'
import type { ClientDashboardState } from './use-client-dashboard'
import { todayInCountry } from '@/lib/today'

/** „Do zapłaty”: kwoty wysłane przez księgową, jeszcze niezapłacone, i szacunek z list płac. */
export function ClientDueCard({ a }: { a: ClientDashboardState }) {
  const { activeCompany, paying, dueRows, estRows, dueTotal, confirmPaid } = a
  // Karta tylko przy wybranej firmie i gdy jest co zapłacić
  if (!activeCompany || (!dueRows.length && !estRows.length)) return null
  return (
    <Card className="border-orange-200 bg-orange-50/50 dark:border-orange-500/30 dark:bg-orange-500/10">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <BanknoteIcon className="h-5 w-5 text-orange-700 dark:text-orange-400" />
          {dueRows.length > 0 ? `Do zapłaty: ${pln(dueTotal)}` : 'Do zapłaty (szacunek)'}
        </CardTitle>
        <CardDescription>
          {dueRows.length > 0
            ? 'Podatki i składki wyliczone i zatwierdzone przez księgową'
            : 'Szacunek z list płac, dopóki księgowa nie prześle kwot'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {dueRows.length > 0 && (
          <ul className="divide-y rounded-xl border bg-card">
            {dueRows.map(r => {
              const overdue = r.due_date && r.due_date < todayInCountry()
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <span className="font-semibold">{DUE_LABEL[r.tax_type] ?? r.tax_type}</span>
                  <span className="text-sm text-muted-foreground">za {monthLabelLower(r.month)}</span>
                  <span className="ml-auto flex items-center gap-1 font-bold tabular-nums">
                    {pln(left(r))}
                    <CopyButton value={left(r).toFixed(2).replace('.', ',')} label="kwota" />
                  </span>
                  <span
                    className={`w-full text-xs sm:w-auto ${overdue ? 'font-medium text-red-600' : 'text-muted-foreground'}`}
                  >
                    termin {plDate(r.due_date)}
                    {overdue ? ' (po terminie)' : ''}
                    {Number(r.paid_amount) > 0.005
                      ? ` · zapłacono ${pln(Number(r.paid_amount))} z ${pln(Number(r.amount))}`
                      : ''}
                  </span>
                  {r.account_number && (
                    <span className="flex w-full items-center gap-1 font-mono text-xs text-muted-foreground">
                      rachunek: {r.account_number}
                      <CopyButton value={r.account_number.replace(/\s/g, '')} label="numer rachunku" />
                    </span>
                  )}
                  <span className="flex w-full items-center gap-2">
                    {r.client_paid_at ? (
                      <>
                        <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Zapłacono {plDate(r.client_paid_at)}, czekamy na
                          wyciąg
                        </Badge>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          disabled={paying === r.id}
                          onClick={() => confirmPaid(r, true)}
                        >
                          Cofnij
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        disabled={paying === r.id}
                        onClick={() => confirmPaid(r)}
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Zapłacone
                      </Button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        {estRows.length > 0 && (
          <div className="rounded-xl border border-dashed bg-card">
            <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Szacunek z list płac (Kadry) – do czasu kwoty od księgowej
            </p>
            <ul className="divide-y">
              {estRows.map(r => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <span className="font-semibold">{DUE_LABEL[r.tax_type] ?? r.tax_type}</span>
                  <span className="text-sm text-muted-foreground">za {monthLabelLower(r.month)}</span>
                  <Badge variant="outline" className="font-normal">
                    szacunek
                  </Badge>
                  <span className="ml-auto font-bold tabular-nums text-muted-foreground">≈ {pln(r.amount)}</span>
                  <span className="w-full text-xs text-muted-foreground">
                    termin {plDate(r.due_date)} · z: {r.lists.join(', ')}
                  </span>
                </li>
              ))}
            </ul>
            <p className="px-4 pb-3 text-xs text-muted-foreground">
              Zaliczki PIT i składki ZUS (pracownika, zdrowotna i pracodawcy) zsumowane z list wypłaconych w tym
              miesiącu. Właściwą kwotę przyśle księgowa – wtedy szacunek znika.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
