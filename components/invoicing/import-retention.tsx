'use client'

import { APP_LOCALE } from '@/lib/country'
import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import type { ImportInvoice } from '@/lib/import/types'

export const invoiceKeyOf = (i: Pick<ImportInvoice, 'number' | 'issue_date'>) => `${i.number}|${i.issue_date}`

const fmtMoney = (n: number, cur = 'UAH') =>
  n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
  (cur === 'UAH' ? ' грн' : ` ${cur}`)
const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE) : '—')
const pct = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })}%` : ''

/**
 * Faktury zapłacone częściowo, pogrupowane wg kontrahenta: zaznaczasz, które pozostałe kwoty to kaucje
 * (kontrahent zatrzymał je do końca gwarancji), a które to zwykła niedopłata.
 */
export function RetentionPicker({
  invoices,
  value,
  onChange,
}: {
  invoices: ImportInvoice[]
  value: Record<string, boolean>
  onChange: (v: Record<string, boolean>) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; nip: string | null; list: ImportInvoice[] }>()
    for (const i of invoices) {
      if (!i.payment || i.gross_amount <= 0 || i.payment.paid_amount <= 0 || i.payment.remaining <= 0.005) continue
      const key = i.counterparty_nip || i.counterparty_name || '—'
      const g = m.get(key) ?? { name: i.counterparty_name ?? '—', nip: i.counterparty_nip, list: [] }
      g.list.push(i)
      m.set(key, g)
    }
    return [...m.entries()]
      .map(([key, g]) => ({ key, ...g, total: g.list.reduce((s, i) => s + i.payment!.remaining, 0) }))
      .sort((a, b) => b.total - a.total)
  }, [invoices])
  const all = groups.flatMap(g => g.list)
  const chosen = all.filter(i => value[invoiceKeyOf(i)])
  const chosenSum = chosen.reduce((s, i) => s + i.payment!.remaining, 0)

  const setMany = (list: ImportInvoice[], on: boolean) => {
    const next = { ...value }
    for (const i of list) next[invoiceKeyOf(i)] = on
    onChange(next)
  }

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 font-medium">
            <ShieldCheck className="h-4 w-4 text-sky-700 dark:text-sky-400" /> Kaucje: co zostało do zapłaty
          </p>
          <p className="text-xs text-muted-foreground">
            {all.length} faktur zapłaconych częściowo u {groups.length} kontrahentów. Zaznaczone reszty zapiszemy jako
            kaucję (faktura pokaże „kaucja zatrzymana” i przypomni o zwrocie), niezaznaczone jako zwykłą niedopłatę.
            Teraz:{' '}
            <b>
              {chosen.length} kaucji na {fmtMoney(chosenSum)}
            </b>
            .
          </p>
        </div>
        <div className="flex gap-3 text-xs">
          <button type="button" className="underline" onClick={() => setMany(all, true)}>
            Wszystkie to kaucje
          </button>
          <button type="button" className="underline" onClick={() => setMany(all, false)}>
            Żadna
          </button>
        </div>
      </div>
      <div className="divide-y rounded-md border">
        {groups.map(g => {
          const on = g.list.filter(i => value[invoiceKeyOf(i)]).length
          return (
            <div key={g.key} className="text-sm">
              <div className="flex items-center gap-2 p-2">
                <Checkbox
                  checked={on === g.list.length ? true : on === 0 ? false : 'indeterminate'}
                  onCheckedChange={v => setMany(g.list, v === true)}
                  aria-label={`Kaucje: ${g.name}`}
                />
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1 text-left"
                  onClick={() => setOpen(open === g.key ? null : g.key)}
                >
                  {open === g.key ? (
                    <ChevronDown className="h-4 w-4 shrink-0" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">{g.name}</span>
                  {g.nip && <span className="shrink-0 text-xs text-muted-foreground">{g.nip}</span>}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {g.list.length} fakt. · {fmtMoney(g.total)}
                </span>
              </div>
              {open === g.key && (
                <div className="space-y-1 px-2 pb-2 pl-9">
                  {g.list.map(i => (
                    <label key={invoiceKeyOf(i)} className="flex flex-wrap items-center gap-2 text-xs">
                      <Checkbox
                        checked={!!value[invoiceKeyOf(i)]}
                        onCheckedChange={v => onChange({ ...value, [invoiceKeyOf(i)]: v === true })}
                      />
                      <span className="font-medium">{i.number}</span>
                      <span className="text-muted-foreground">{fmtDate(i.issue_date)}</span>
                      <span>
                        brutto {fmtMoney(i.gross_amount, i.currency)}, zapłacono{' '}
                        {fmtMoney(i.payment!.paid_amount, i.currency)}
                        {i.payment!.payment_date && ` (${fmtDate(i.payment!.payment_date)})`}, zostało{' '}
                        <b>{fmtMoney(i.payment!.remaining, i.currency)}</b>
                      </span>
                      <span className="text-muted-foreground">
                        {pct(i.payment!.remaining, i.gross_amount)} brutto · {pct(i.payment!.remaining, i.net_amount)}{' '}
                        netto
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
