'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ChevronRight, Download, ExternalLink, Receipt } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { TileState } from '@/components/client/tile-state'
import { sharedGet } from '@/lib/client/shared-get'
import { noFormula } from '@/lib/security/csv-safe'
import { todayInCountry } from '@/lib/today'

/** Zestawienie faktur do zapłaty w CSV (Excel: średniki, przecinek dziesiętny, BOM dla polskich znaków). */
export function purchasesDueCsv(
  data: Pick<DueData, 'invoices' | 'total' | 'totalNet' | 'overdueTotal' | 'overdueTotalNet'>,
): string {
  const head = [
    'Dostawca',
    'Numer faktury',
    'Data wystawienia',
    'Termin płatności',
    'Dni po terminie',
    'Netto do zapłaty',
    'Brutto do zapłaty',
    'Waluta',
    'Netto PLN',
    'VAT PLN',
    'Brutto PLN',
    'Status',
  ]
  const rows = data.invoices.map(r => {
    const late = r.due_date ? -daysTo(r.due_date) : 0
    return [
      r.seller || '',
      r.number || '',
      r.issue_date || '',
      r.due_date || '',
      r.overdue && late > 0 ? String(late) : '',
      r.remaining_net,
      r.remaining,
      r.currency,
      r.remaining_net_pln,
      Math.round((r.remaining_pln - r.remaining_net_pln) * 100) / 100,
      r.remaining_pln,
      r.overdue ? 'po terminie' : STATUS_NOTE[r.status] || 'do zapłaty',
    ]
  })
  const pl = (v: number) => v.toFixed(2).replace('.', ',')
  const sum = [
    'RAZEM',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    data.totalNet,
    Math.round((data.total - data.totalNet) * 100) / 100,
    data.total,
    `w tym po terminie: netto ${pl(data.overdueTotalNet)}, brutto ${pl(data.overdueTotal)}`,
  ]
  return '\uFEFF' + [head, ...rows, sum].map(l => l.map(csvCell).join(';')).join('\r\n')
}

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
  remaining_net: number
  remaining_net_pln: number
  status: string
  overdue: boolean
}

type DueData = {
  count: number
  total: number
  totalNet: number
  overdueCount: number
  overdueTotal: number
  overdueTotalNet: number
  nextDue: string | null
  invoices: DueInvoice[]
}

const money = (v: number, currency = 'UAH') => (Number(v) || 0).toLocaleString('uk-UA', { style: 'currency', currency })
const plDate = (d: string | null) =>
  d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString(APP_LOCALE) : '—'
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

const vatOf = (gross: number, net: number) => Math.round(((Number(gross) || 0) - (Number(net) || 0)) * 100) / 100

const STATUS_NOTE: Record<string, string> = { partial: 'częściowo zapłacona', transfer_ordered: 'przelew zlecony' }

const csvCell = (v: string | number) => {
  const t = typeof v === 'number' ? v.toFixed(2).replace('.', ',') : noFormula(v)
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

function downloadCsv(data: DueData) {
  const blob = new Blob([purchasesDueCsv(data)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `faktury-do-zaplaty-${todayInCountry()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

/** Miejsce na liście zapisane w stanie wpisu historii (tylko „Wstecz” je widzi). */
const DUE_KEY = 'miskDueList'

/**
 * Kafel „Faktury do zapłaty” w karcie „Co trzeba zrobić” na Panelu klienta:
 * liczba i kwota niezapłaconych faktur zakupowych (bez zapłaty na wyciągu), po kliknięciu okno z listą od najbliższego terminu.
 */
export function PurchasesDueTile({ companyId }: { companyId: string }) {
  const router = useRouter()
  const [data, setData] = useState<DueData | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const listTop = useRef(0)

  useEffect(() => {
    let alive = true
    setData(null)
    setFailed(false)
    sharedGet(`/api/client/purchases-due?company_id=${encodeURIComponent(companyId)}`)
      .then(({ json: j }) => {
        if (!alive) return
        if (j) setData(j as unknown as DueData)
        else setFailed(true)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [companyId])

  // „Wstecz” z faktury otwiera okno znowu, w tym samym miejscu listy. Miejsce leży przy wpisie historii,
  // więc zwykłe wejście na Panel klienta okna nie otwiera.
  const ready = !!data
  useEffect(() => {
    const state = window.history.state as Record<string, unknown> | null
    const saved = state?.[DUE_KEY] as { companyId?: string; top?: number } | undefined
    if (!ready || !saved) return
    const { [DUE_KEY]: _used, ...rest } = state!
    window.history.replaceState(rest, '')
    if (saved.companyId !== companyId) return
    listTop.current = saved.top ?? 0
    setOpen(true)
  }, [ready, companyId])

  const openInvoice = (id: string) => {
    window.history.replaceState(
      { ...window.history.state, [DUE_KEY]: { companyId, top: list.current?.scrollTop ?? 0 } },
      '',
    )
    router.push(`/ksef/${id}?from=invoices&back=${encodeURIComponent('/client')}`)
  }

  if (!data) return <TileState label="Faktury do zapłaty" failed={failed} />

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
            overdue
              ? 'bg-gradient-to-br from-[oklch(0.68_0.19_30)] to-[oklch(0.56_0.20_25)]'
              : 'bg-gradient-to-br from-[oklch(0.80_0.15_75)] to-[oklch(0.66_0.16_55)]'
          }`}
        >
          <Receipt className="h-4 w-4" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="whitespace-nowrap text-sm font-semibold text-white">Faktury do zapłaty</span>
            <span className="whitespace-nowrap text-sm font-bold tabular-nums text-white">
              {money(data.total)} <span className="text-[10px] font-normal text-white/60">brutto</span>
            </span>
          </span>
          {data.count > 0 && (
            <span className="self-end text-right text-[10px] tabular-nums text-white/50">
              (netto {money(data.totalNet)} + VAT {money(vatOf(data.total, data.totalNet))})
            </span>
          )}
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
              <span className="text-base font-bold tabular-nums">{money(data.total)} brutto</span>
              <span className="text-xs font-normal text-muted-foreground">
                (netto {money(data.totalNet)} + VAT {money(vatOf(data.total, data.totalNet))})
              </span>
            </DialogTitle>
            <DialogDescription>
              {data.count === 0
                ? 'Brak niezapłaconych faktur zakupowych.'
                : `${data.count} ${fakturWord(data.count)} bez zapłaty na wyciągu, od najbliższego terminu.${
                    overdue
                      ? ` Po terminie: ${data.overdueCount} na ${money(data.overdueTotal)} brutto (netto ${money(data.overdueTotalNet)}).`
                      : ''
                  }`}
            </DialogDescription>
          </DialogHeader>
          {data.count > 0 && (
            <ul
              ref={el => {
                list.current = el
                if (el && listTop.current) {
                  el.scrollTop = listTop.current
                  listTop.current = 0
                }
              }}
              className="min-h-0 flex-1 divide-y overflow-y-auto"
            >
              {data.invoices.map(r => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => openInvoice(r.id)}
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
                      <span className="font-bold tabular-nums">
                        {money(r.remaining, r.currency)}{' '}
                        <span className="text-[10px] font-normal text-muted-foreground">brutto</span>
                      </span>
                      <span className="text-[10px] tabular-nums text-muted-foreground">
                        (netto {money(r.remaining_net, r.currency)})
                      </span>
                      <span
                        className={`flex items-center gap-1 text-xs ${r.overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}
                      >
                        {r.overdue && <AlertTriangle className="h-3 w-3" />}
                        termin {dueText(r)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
            <Link
              href={listHref}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Otwórz w Faktury → Zakupy
            </Link>
            <span className="flex items-center gap-2">
              {data.count > 0 && (
                <button
                  type="button"
                  onClick={() => downloadCsv(data)}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5" />
                  Pobierz zestawienie (CSV)
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted"
              >
                Zamknij
              </button>
            </span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
