'use client'

import { RefundPersonSelect } from '@/components/invoicing/refund-person-select'
import type { RefundPerson } from '@/lib/invoicing/refunds-core'
import { PRIVATE_TEXTS as T } from '@/lib/invoicing/private-purchase-texts'

const plDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(T.locale)

/**
 * Pod znaczkiem płatności zakupu oznaczonego jako prywatny: „do zwrotu firmie” / „rozliczony”,
 * czyj to zakup (ta sama lista osób co „Komu zwrócić?”) i przycisk „Rozliczone”.
 */
export function PrivatePurchaseNote({
  status,
  settledAt,
  by,
  people,
  onWho,
  onSettled,
}: {
  status: 'owed' | 'settled' | string
  settledAt?: string | null
  by?: string | null
  people?: RefundPerson[]
  onWho?: (key: string | null) => void
  onSettled?: (settled: boolean) => void
}) {
  const owed = status === 'owed'
  return (
    <div className="mt-1 max-w-[12rem] whitespace-normal text-[11px] leading-tight" title={T.noteTitle}>
      <span
        className={
          owed ? 'font-medium text-fuchsia-700 dark:text-fuchsia-400' : 'text-emerald-700 dark:text-emerald-400'
        }
      >
        {owed ? T.owed : T.settled(settledAt ? plDate(settledAt) : '')}
      </span>
      {onSettled && (
        <button
          type="button"
          className={`ml-1 underline hover:no-underline ${owed ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}`}
          onClick={() => onSettled(owed)}
        >
          {owed ? T.settledShort : T.undoSettled}
        </button>
      )}
      {people && onWho && (
        <div className="mt-1">
          <RefundPersonSelect people={people} value={by} onChange={onWho} placeholder={T.whoPlaceholder} />
        </div>
      )}
    </div>
  )
}

/**
 * „Prywatne zakupy” na liście Zakupów: ile kto ma oddać firmie (z wczytanej listy, tylko „do zwrotu”).
 */
export function PrivateOwedSummary({
  invoices,
  people,
}: {
  invoices: { private_status?: string | null; private_by?: string | null; gross_amount?: number | null }[]
  people: RefundPerson[]
}) {
  const sums = new Map<string, number>()
  for (const i of invoices) {
    if (i.private_status !== 'owed') continue
    const k = i.private_by ?? ''
    sums.set(k, (sums.get(k) ?? 0) + (Number(i.gross_amount) || 0))
  }
  const money = (n: number) =>
    `${n.toLocaleString(T.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${T.currency}`
  const parts = [...sums.entries()].map(([k, v]) => {
    const name = k ? (people.find(p => p.key === k)?.name ?? '?') : T.summaryNobody
    return `${name} ${money(v)}`
  })
  return (
    <span className="text-sm text-fuchsia-700 dark:text-fuchsia-400">
      {parts.length ? `${T.summaryOwed} ${parts.join(' · ')}` : T.summaryNone}
    </span>
  )
}
