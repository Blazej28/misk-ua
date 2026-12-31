'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Landmark, Link2, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { api, matchBankTx } from './api'

interface Tx {
  id?: string
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  title: string | null
}
interface Data {
  migrated: boolean
  company_id: string
  /** konto przedpłatowe dostawcy tej faktury (np. ОККО) i jego saldo */
  prepaid?: { account_id: string; seller_name: string; balance: number } | null
  invoice: { currency: string; gross: number; paid_amount: number; payment_status: string; remaining: number }
  payments: {
    id: string
    amount: number
    payment_date: string
    split_payment: boolean
    prepaid?: boolean
    vat_amount: number | null
    bank_transaction_id: string | null
    tx: Tx | null
  }[]
  candidates: { tx: Tx & { id: string }; score: number; reasons: string[]; amount: number }[]
}

const money = (v: number, c = 'UAH') =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`

/** Faktura zakupowa ↔ wyciąg: którymi przelewami ją zapłacono i które wydatki do niej pasują. */
export function PurchaseBankPanel({ id, onChange }: { id: string; onChange?: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/invoicing/bank/purchase/${id}`))
    } catch {
      setData(null)
    }
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  const link = async (txId: string, amount: number) => {
    setBusy(txId)
    try {
      const r = await matchBankTx(txId, { action: 'match', parts: [{ source: 'purchase', id, amount }] })
      if (!r) return
      toast.success('Powiązano przelew z fakturą')
      await load()
      onChange?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const unlink = async (txId: string) => {
    setBusy(txId)
    try {
      await api(`/api/invoicing/bank/transactions/${txId}`, { method: 'DELETE' })
      toast.success('Cofnięto powiązanie')
      await load()
      onChange?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const prepaidCall = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key)
    try {
      const r = await api<{ settled?: number; amount?: number }>('/api/invoicing/bank/prepaid', {
        method: 'POST',
        body: JSON.stringify({ company_id: data?.company_id, ...body }),
      })
      if (body.action === 'settle' && !r.settled)
        toast.info('На передоплаті немає вільного балансу у валюті цього рахунку.')
      else toast.success(ok)
      await load()
      onChange?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!data || !data.migrated) return null
  const cur = data.invoice.currency
  const status =
    data.invoice.payment_status === 'paid'
      ? 'zapłacona'
      : data.invoice.payment_status === 'partial'
        ? `zapłacona częściowo, zostało ${money(data.invoice.remaining, cur)}`
        : 'do zapłaty'

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Landmark className="h-4 w-4 text-muted-foreground" />
        <h3 className="font-semibold">Zapłata z wyciągu</h3>
        <Badge variant={data.invoice.payment_status === 'paid' ? 'secondary' : 'outline'}>{status}</Badge>
      </div>

      {data.payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Żaden przelew z wgranych wyciągów nie jest jeszcze powiązany z tą fakturą.
        </p>
      ) : (
        <ul className="space-y-2">
          {data.payments.map(p => (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <span className="font-medium tabular-nums">{money(p.amount, cur)}</span>
                <span className="ml-2 text-muted-foreground">{p.payment_date}</span>
                {p.prepaid && (
                  <Badge variant="outline" className="ml-2 border-violet-300 text-violet-700 dark:text-violet-300">
                    з передоплати
                  </Badge>
                )}
                {p.split_payment && (
                  <Badge variant="outline" className="ml-2">
                    split payment{p.vat_amount ? ` · VAT ${money(p.vat_amount, cur)}` : ''}
                  </Badge>
                )}
                {p.tx && (
                  <div className="truncate text-xs text-muted-foreground">
                    {[p.tx.counterparty_name, p.tx.title].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
              {p.prepaid ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    prepaidCall(p.id, { action: 'unsettle', payment_id: p.id }, 'Зарахування з передоплати скасовано')
                  }
                  disabled={busy === p.id}
                  title="Рахунок знову до сплати, а сума повертається на баланс передоплати"
                >
                  <Undo2 className="mr-1 h-4 w-4" /> Cofnij
                </Button>
              ) : (
                p.bank_transaction_id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => unlink(p.bank_transaction_id!)}
                    disabled={busy === p.bank_transaction_id}
                  >
                    <Undo2 className="mr-1 h-4 w-4" /> Cofnij
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      {data.prepaid && data.invoice.remaining > 0.005 && data.prepaid.balance > 0.005 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-violet-200 px-3 py-2 text-sm dark:border-violet-500/30">
          <span>
            Передоплата у {data.prepaid.seller_name}: баланс {money(data.prepaid.balance, cur)}
          </span>
          <Button
            size="sm"
            onClick={() =>
              prepaidCall(
                'prepaid',
                { action: 'settle', id: data.prepaid!.account_id, invoice_id: id },
                'Рахунок зараховано з передоплати',
              )
            }
            disabled={busy === 'prepaid'}
          >
            {busy === 'prepaid' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Link2 className="mr-1 h-4 w-4" />
            )}{' '}
            Зарахувати з передоплати
          </Button>
        </div>
      )}

      {data.candidates.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Pasujące wydatki z wyciągu
          </p>
          {data.candidates.map(c => (
            <div
              key={c.tx.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <span className="font-medium tabular-nums">{money(Math.abs(c.tx.amount), c.tx.currency)}</span>
                <span className="ml-2 text-muted-foreground">{c.tx.booking_date}</span>
                <div className="truncate text-xs text-muted-foreground">
                  {[c.tx.counterparty_name, c.tx.title].filter(Boolean).join(' · ')}
                </div>
                <div className="text-xs text-muted-foreground">{c.reasons.join(', ')}</div>
              </div>
              <Button size="sm" onClick={() => link(c.tx.id, c.amount)} disabled={busy === c.tx.id}>
                {busy === c.tx.id ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Link2 className="mr-1 h-4 w-4" />
                )}{' '}
                Powiąż {money(c.amount, cur)}
              </Button>
            </div>
          ))}
        </div>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        Wszystkie operacje znajdziesz w{' '}
        <Link href="/invoices/bank?filter=outgoing" className="underline">
          wyciągach bankowych
        </Link>
        .
      </p>
    </div>
  )
}
