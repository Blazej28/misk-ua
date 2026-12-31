'use client'

import { APP_LOCALE } from '@/lib/country'
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/http/client'
import { prettyAccount } from '@/lib/bank/accounts'
import { goBackInApp } from '@/lib/nav-back'

interface Tx {
  id: string
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  bank_ref: string | null
  own_account: string | null
  own_bank: string | null
  source: 'bank_api' | 'statement'
  invoices: { amount: number; number: string | null; purchase: boolean }[]
}

interface Data {
  company: {
    name: string
    nip: string | null
    address: string | null
    street: string | null
    city: string | null
    postal_code: string | null
  } | null
  transactions: Tx[]
}

const money = (v: number, c: string) =>
  `${Math.abs(v).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
const date = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(APP_LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' })
const acc = (n: string | null) => (n ? prettyAccount(n) : '—')

export default function PaymentConfirmationPage() {
  return (
    <Suspense>
      <PaymentConfirmation />
    </Suspense>
  )
}

/**
 * „Potwierdzenie płatności” z operacji zapisanej w MiSK (z połączenia z bankiem albo z wgranego wyciągu):
 * ?tx= (operacja z Wyciągów bankowych), ?ksef= (faktura zakupu/sprzedaży z KSeF), ?invoice= (faktura sprzedaży wystawiona w MiSK).
 * Drukuj → „Zapisz jako PDF”. To nie jest potwierdzenie wystawione przez bank.
 */
function PaymentConfirmation() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const sp = useSearchParams()
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const q = ['tx', 'ksef', 'invoice'].map(k => (sp.get(k) ? `&${k}=${encodeURIComponent(sp.get(k)!)}` : '')).join('')

  useEffect(() => {
    if (!cid) return
    let off = false
    setData(null)
    setError(null)
    api<Data>(`/api/invoicing/bank/confirmation?company_id=${cid}${q}`)
      .then(r => !off && setData(r))
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
  }, [cid, q])

  const c = data?.company
  const address = c
    ? c.address || [c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : ''
  const now = new Date().toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" size="sm" onClick={() => goBackInApp('/invoices/bank', router.push)}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Назад
        </Button>
        <Button size="sm" className="ml-auto" onClick={() => window.print()} disabled={!data?.transactions.length}>
          <Printer className="mr-2 h-4 w-4" /> Друк / зберегти PDF
        </Button>
      </div>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
      )}
      {!data && !error && (
        <div className="flex justify-center p-8 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
      {data && !data.transactions.length && (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">
          Цей рахунок ще не зіставлено з жодною операцією з виписки. Підтвердження з’явиться, коли переказ потрапить до
          банківських виписок (з підключення до банку або із завантаженої виписки) і буде зіставлений з рахунком.
        </p>
      )}

      {data?.transactions.map(t => {
        const out = t.amount < 0
        return (
          <section
            key={t.id}
            className="break-inside-avoid space-y-4 rounded-lg border bg-background p-6 text-sm print:break-after-page print:rounded-none print:border-0"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h1 className="text-xl font-semibold">Підтвердження {out ? 'оплати' : 'отримання оплати'}</h1>
                <p className="text-muted-foreground">Операція від {date(t.booking_date)}</p>
              </div>
              <div className="text-right text-2xl font-semibold tabular-nums">{money(t.amount, t.currency)}</div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <p className="text-xs uppercase text-muted-foreground">{out ? 'Платник' : 'Отримувач'}</p>
                <p className="font-medium">{c?.name ?? '—'}</p>
                {address && <p>{address}</p>}
                {c?.nip && <p>Код {c.nip}</p>}
                <p className="font-mono">{acc(t.own_account)}</p>
                {t.own_bank && <p className="text-muted-foreground">{t.own_bank}</p>}
              </div>
              <div className="space-y-1">
                <p className="text-xs uppercase text-muted-foreground">{out ? 'Отримувач' : 'Платник'}</p>
                <p className="font-medium">{t.counterparty_name ?? '—'}</p>
                <p className="font-mono">{acc(t.counterparty_account)}</p>
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-xs uppercase text-muted-foreground">Призначення платежу</p>
              <p className="break-words">{t.title ?? '—'}</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <p className="text-xs uppercase text-muted-foreground">Дата операції</p>
                <p>{date(t.booking_date)}</p>
              </div>
              {t.bank_ref && (
                <div className="space-y-1">
                  <p className="text-xs uppercase text-muted-foreground">Номер операції в банку</p>
                  <p className="break-all font-mono">{t.bank_ref}</p>
                </div>
              )}
            </div>

            {t.invoices.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs uppercase text-muted-foreground">Оплачені рахунки</p>
                <ul className="space-y-0.5">
                  {t.invoices.map((i, k) => (
                    <li key={k} className="flex justify-between gap-4">
                      <span>
                        {i.purchase ? 'Рахунок постачальника' : 'Рахунок клієнту'} {i.number ?? ''}
                      </span>
                      <span className="tabular-nums">{money(i.amount, t.currency)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="border-t pt-3 text-xs text-muted-foreground">
              Довідку підготовлено в MiSK {now} на підставі{' '}
              {t.source === 'bank_api'
                ? 'історії рахунку, отриманої через підключення до банку'
                : 'банківської виписки, завантаженої в MiSK'}
              . Це не документ банку: офіційну платіжну інструкцію з відміткою банку можна завантажити в
              інтернет-банкінгу.
            </p>
          </section>
        )
      })}
    </div>
  )
}
