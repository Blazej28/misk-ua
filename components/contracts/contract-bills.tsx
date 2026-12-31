'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/lib/http/client'
import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'

interface Bill {
  id: string
  invoice_number: string | null
  issue_date: string | null
  gross_amount: number | null
  currency: string | null
  payment_status: string | null
}
interface Bills {
  bills: Bill[]
  unassigned: Bill[]
}

const money = (n: number | null, currency: string | null) =>
  (n ?? 0).toLocaleString(APP_LOCALE, { style: 'currency', currency: currency || HOME_CURRENCY })
const date = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

function BillList({ bills }: { bills: Bill[] }) {
  return (
    <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
      {bills.map(b => (
        <li key={b.id} className="flex flex-wrap items-center gap-x-3">
          <Link
            href={`/ksef/${b.id}?from=invoices&back=${encodeURIComponent('/client/contracts')}`}
            className="text-primary hover:underline"
          >
            {b.invoice_number ?? 'faktura'}
          </Link>
          <span className="text-muted-foreground">{date(b.issue_date)}</span>
          <span className="ml-auto">{money(b.gross_amount, b.currency)}</span>
          <span
            className={`text-xs ${b.payment_status === 'paid' ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}
          >
            {b.payment_status === 'paid' ? 'zapłacona' : 'do zapłaty'}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Rachunki przy umowie: przypięte do niej i osobno faktury tego samego kontrahenta, których nikt nie przypiął
 * do żadnej umowy (przy dwóch umowach z jednym dostawcą nie wiadomo, której dotyczą).
 */
export function ContractBills({ companyId, contractId }: { companyId: string; contractId: string }) {
  const [data, setData] = useState<Bills | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let stop = false
    setData(null)
    setFailed(false)
    api<Bills>(
      `/api/contracts/bills?company_id=${encodeURIComponent(companyId)}&contract_id=${encodeURIComponent(contractId)}`,
    )
      .then(r => !stop && setData(r))
      .catch(() => !stop && setFailed(true))
    return () => {
      stop = true
    }
  }, [companyId, contractId])

  if (failed)
    return (
      <p className="rounded-md border p-3 text-sm text-amber-800 dark:text-amber-200">
        Nie udało się wczytać rachunków tej umowy. Otwórz umowę jeszcze raz.
      </p>
    )
  if (!data) return null
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="space-y-2">
        <p className="text-sm font-medium">Rachunki tej umowy ({data.bills.length})</p>
        {data.bills.length ? (
          <BillList bills={data.bills} />
        ) : (
          <p className="text-xs text-muted-foreground">
            Żaden rachunek nie jest przypięty. W „Moich dokumentach” otwórz „Teczka” przy fakturze i wybierz tę umowę.
          </p>
        )}
      </div>
      {data.unassigned.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">
            Inne faktury tego kontrahenta, bez przypisanej umowy ({data.unassigned.length})
          </p>
          <BillList bills={data.unassigned} />
        </div>
      )}
    </div>
  )
}
