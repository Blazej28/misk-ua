'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, ListTodo, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buildTodayItems, uncheckedSources, type Checked, type TodayInput } from '@/lib/client/today'
import { sharedGet } from '@/lib/client/shared-get'
import type { CashGap } from '@/lib/client/cash-gap'
import { summarizeReceivables, type ReceivableRow } from '@/lib/client/receivables'
import { left, type DueRow } from '@/components/client-dashboard/client-dashboard-model'

type View = { invoices: boolean; documents: boolean; finance: boolean; bank: boolean }

/** Licznik z API: 403 = nie dotyczy tej osoby (undefined), każdy inny błąd albo zła odpowiedź = nie wiadomo (null). */
async function check(url: string, read: (json: Record<string, unknown>) => number | null): Promise<Checked> {
  try {
    const r = await sharedGet(url)
    if (r.status === 403) return undefined
    return r.json ? read(r.json) : null
  } catch {
    return null
  }
}
const lengthOf = (v: unknown) => (Array.isArray(v) ? v.length : null)
const numberOf = (v: unknown) => (typeof v === 'number' ? v : null)
/** Czy starczy na najbliższe płatności; bez prawa do salda = nie dotyczy. */
async function checkGap(id: string): Promise<Checked<CashGap>> {
  try {
    const r = await fetch(`/api/client/cash-gap?company_id=${id}`, { cache: 'no-store' })
    if (r.status === 403) return undefined
    const j = r.ok ? await r.json() : null
    return j?.hidden ? undefined : j?.state ? (j as CashGap) : null
  } catch {
    return null
  }
}
const localToday = () => new Date().toLocaleDateString('sv-SE')

/**
 * Panel klienta → „Do zrobienia dziś”: krótka lista spraw na dziś (prośby księgowej, pytania KSeF,
 * podatki/ZUS, faktury kosztowe i sprzedaży po terminie). Każda pozycja prowadzi do listy z tą samą liczbą.
 * Źródło, którego nie udało się wczytać, jest nazwane; „nic pilnego” tylko, gdy sprawdzono wszystko.
 *
 * `due`: undefined = jeszcze się wczytuje, null = nie udało się wczytać.
 */
export function TodayCard({
  companyId,
  view,
  due,
  onRetry,
}: {
  companyId: string
  view: View
  due: DueRow[] | null | undefined
  onRetry: () => void
}) {
  const [counts, setCounts] = useState<Omit<TodayInput, 'taxDueDates'> | null>(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const seq = ++latest.current
    setCounts(null)
    const id = encodeURIComponent(companyId)
    const [missingDocs, ksefQuestions, bankStatements, purchasesOverdue, receivablesOverdue, cashGap] =
      await Promise.all([
        check(`/api/braki?company_id=${id}`, j => lengthOf(j.items)),
        check(`/api/ksef/client-questions?company_id=${id}`, j => lengthOf(j.items)),
        view.bank
          ? check(`/api/invoicing/bank/statements?company_id=${id}`, j => numberOf(j.missing))
          : Promise.resolve(undefined),
        view.documents
          ? check(`/api/client/purchases-due?company_id=${id}`, j => numberOf(j.overdueCount))
          : Promise.resolve(undefined),
        view.invoices
          ? check(`/api/invoicing/invoices?company_id=${id}&payment=unpaid&include_ksef=1`, j =>
              Array.isArray(j.invoices)
                ? summarizeReceivables(j.invoices as ReceivableRow[], localToday()).overdueCount
                : null,
            )
          : Promise.resolve(undefined),
        view.bank ? checkGap(id) : Promise.resolve(undefined),
      ])
    if (seq !== latest.current) return
    setCounts({ missingDocs, ksefQuestions, bankStatements, purchasesOverdue, receivablesOverdue, cashGap })
  }, [companyId, view.documents, view.invoices, view.bank])
  useEffect(() => {
    void load()
    return () => {
      latest.current++
    }
  }, [load])

  if (!counts || (view.finance && due === undefined))
    return (
      <p className="flex items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> Sprawdzamy, co jest do zrobienia dziś…
      </p>
    )

  const input: TodayInput = {
    ...counts,
    taxDueDates: !view.finance
      ? undefined
      : due && due.filter(r => left(r) > 0.005 && !r.client_paid_at).map(r => r.due_date ?? null),
  }
  const items = buildTodayItems(input, localToday())
  const unchecked = uncheckedSources(input)
  const retry = () => {
    void load()
    if (input.taxDueDates === null) onRetry()
  }

  if (!items.length && !unchecked.length) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-emerald-300/70 bg-emerald-50/50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/5 dark:text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
        Do zrobienia dziś: nic pilnego. Mniej gonienia, więcej czasu dla firmy.
      </p>
    )
  }

  return (
    <section aria-labelledby="today-title" className="rounded-lg border bg-card p-4">
      <h2 id="today-title" className="mb-2 flex items-center gap-2 font-medium">
        <ListTodo className="h-4 w-4" aria-hidden /> Do zrobienia dziś{items.length ? ` (${items.length})` : ''}
      </h2>
      {items.length > 0 && (
        <ul className="divide-y">
          {items.map(i => (
            <li key={i.key}>
              <Link
                href={i.href}
                className="group flex items-center gap-2 py-2 text-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {i.urgent ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-700 dark:text-red-400" aria-label="Pilne" />
                ) : (
                  <span className="h-4 w-4 shrink-0" aria-hidden />
                )}
                <span className={'flex-1 ' + (i.urgent ? 'font-medium text-red-800 dark:text-red-300' : '')}>
                  {i.text}
                  {i.hint && <span className="block text-xs font-normal text-muted-foreground">{i.hint}</span>}
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {unchecked.length > 0 && (
        <div
          className="mt-1 flex flex-wrap items-center gap-2 text-sm text-amber-800 dark:text-amber-200"
          role="status"
        >
          <span>Nie udało się sprawdzić: {unchecked.join(', ')}.</span>
          <Button size="sm" variant="outline" onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}
    </section>
  )
}
