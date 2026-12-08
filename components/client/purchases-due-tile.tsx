'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ChevronRight, ExternalLink, Loader2, Receipt } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type DueInvoice = {
  id: string
  number: string | null
  seller: string | null
  issue_date: string | null
  due_date: string | null
  currency: string
  gross: number
  remaining: number
  remaining_pln: number
  status: string
  overdue: boolean
}

type DueData = {
  count: number
  total: number
  overdueCount: number
  overdueTotal: number
  nextDue: string | null
  invoices: DueInvoice[]
}

const money = (v: number, currency = 'UAH') => (Number(v) || 0).toLocaleString('pl-PL', { style: 'currency', currency })
const plDate = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pl-PL') : '—')
const daysTo = (d: string) => {
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  return Math.round((new Date(d + 'T12:00:00').getTime() - today.getTime()) / 86400000)
}
const fakturWord = (n: number) =>
  n === 1 ? 'faktura' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'faktury' : 'faktur'

function dueText(r: DueInvoice) {
  if (!r.due_date) return 'bez terminu'
  const d = daysTo(r.due_date)
  if (d < 0) return `${plDate(r.due_date)} · ${-d} dni po terminie`
  if (d === 0) return `${plDate(r.due_date)} · dziś`
  if (d === 1) return `${plDate(r.due_date)} · jutro`
  return `${plDate(r.due_date)} · za ${d} dni`
}

const STATUS_NOTE: Record<string, string> = { partial: 'częściowo zapłacona', transfer_ordered: 'przelew zlecony' }

/**
 * Kafel „Faktury do zapłaty” w karcie „Co trzeba zrobić” na Panelu klienta:
 * liczba i kwota niezapłaconych faktur zakupowych (bez zapłaty na wyciągu), po kliknięciu okno z listą od najbliższego terminu.
 */
export function PurchasesDueTile({ companyId }: { companyId: string }) {
  const router = useRouter()
  const [data, setData] = useState<DueData | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let alive = true
    setData(null)
    fetch(`/api/client/purchases-due?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (alive && j) setData(j as DueData)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [companyId])

  if (!data) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/10">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10">
          <Loader2 className="h-4 w-4 animate-spin text-white/60" />
        </span>
        <span className="text-sm text-white/60">Faktury do zapłaty…</span>
      </div>
    )
  }

  const overdue = data.overdueCount > 0
  const listHref = '/invoices?tab=purchases&unpaid=1&m=all'

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex w-full items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
      >
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white ${
            overdue ? 'bg-gradient-to-br from-[oklch(0.68_0.19_30)] to-[oklch(0.56_0.20_25)]' : 'bg-gradient-to-br from-[oklch(0.80_0.15_75)] to-[oklch(0.66_0.16_55)]'
          }`}
        >
          <Receipt className="h-4 w-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-white">Faktury do zapłaty</span>
            <span className="text-sm font-bold tabular-nums text-white">{money(data.total)}</span>
          </span>
          <span className="truncate text-xs text-white/60">
            {data.count === 0 ? (
              'Wszystkie zakupy zapłacone'
            ) : (
              <>
                {data.count} {fakturWord(data.count)}
                {overdue ? (
                  <span className="font-semibold text-[oklch(0.80_0.14_30)]"> · {data.overdueCount} po terminie</span>
                ) : data.nextDue ? (
                  ` · najbliższy termin ${plDate(data.nextDue)}`
                ) : null}
              </>
            )}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-2xl">
          <DialogHeader className="border-b px-5 pb-4 pt-5">
            <DialogTitle className="flex flex-wrap items-baseline gap-x-2">
              Faktury zakupowe do zapłaty
              <span className="text-base font-bold tabular-nums">{money(data.total)}</span>
            </DialogTitle>
            <DialogDescription>
              {data.count === 0
                ? 'Brak niezapłaconych faktur zakupowych.'
                : `${data.count} ${fakturWord(data.count)} bez zapłaty na wyciągu, od najbliższego terminu.${
                    overdue ? ` Po terminie: ${data.overdueCount} na ${money(data.overdueTotal)}.` : ''
                  }`}
            </DialogDescription>
          </DialogHeader>
          {data.count > 0 && (
            <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
              {data.invoices.map(r => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => router.push(`/ksef/${r.id}?from=invoices&back=${encodeURIComponent('/client')}`)}
                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-5 py-3 text-left transition-colors hover:bg-muted/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.seller || 'Dostawca nieznany'}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.number || 'bez numeru'} · wyst. {plDate(r.issue_date)}
                        {STATUS_NOTE[r.status] ? ` · ${STATUS_NOTE[r.status]}` : ''}
                      </span>
                    </span>
                    <span className="flex flex-col items-end">
                      <span className="font-bold tabular-nums">{money(r.remaining, r.currency)}</span>
                      <span className={`flex items-center gap-1 text-xs ${r.overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
                        {r.overdue && <AlertTriangle className="h-3 w-3" />}
                        termin {dueText(r)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between gap-3 border-t px-5 py-3">
            <Link href={listHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
              <ExternalLink className="h-3.5 w-3.5" />
              Otwórz w Faktury → Zakupy
            </Link>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">
              Zamknij
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
