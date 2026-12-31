'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { FileSignature, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from './api'

type Kind = 'retention_short' | 'retention_long' | 'cost' | 'other'
interface Line {
  kind: Kind
  label: string
  amount: number
  due_date: string | null
}
interface State {
  contract: { id: string; contract_number: string | null; status: 'draft' | 'confirmed' } | null
  project: { id: string; name: string } | null
  expected: Line[]
  expectedTotal: number
  expectedTransfer: number
  comparison: { expected: number; shortfall: number; unexplained: number; matches: boolean }
  hasPayments: boolean
  applied: (Line & { id: string })[]
  appliedTotal: number
}

const KIND_SHORT: Record<Kind, string> = {
  retention_short: 'kaucja krótkoterminowa',
  retention_long: 'kaucja długoterminowa',
  cost: 'koszt budowy',
  other: 'inne',
}

const fmt = (n: number, cur: string) =>
  new Intl.NumberFormat('uk-UA', { style: 'currency', currency: cur || 'UAH' }).format(Number(n) || 0)

/**
 * Rozpisanie niedopłaty faktury wg umowy projektu: kaucja krótko- i długoterminowa oraz koszty budowy.
 * Kaucje zasilają kaucję faktury, koszty są księgowane jako potrącenie (kompensata).
 */
export function InvoiceDeductions({
  source,
  id,
  currency,
  canEdit,
  reloadKey,
  onChanged,
}: {
  source: 'app' | 'ksef'
  id: string
  currency: string
  canEdit: boolean
  reloadKey: unknown
  onChanged: () => void
}) {
  const [st, setSt] = useState<State | null>(null)
  const [amounts, setAmounts] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<State>(`/api/invoicing/deductions?source=${source}&id=${id}`)
      setSt(r)
      setAmounts(r.expected.map(l => String(l.amount)))
    } catch {
      setSt(null)
    }
  }, [source, id])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  if (!st || (!st.contract && !st.applied.length)) {
    if (st?.project && !st.contract) {
      return (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <FileSignature className="h-4 w-4" /> Dodaj umowę w{' '}
          <Link className="text-primary hover:underline" href={`/invoices/projects/${st.project.id}`}>
            projekcie „{st.project.name}”
          </Link>
          , a niższa wpłata rozpisze się na kaucje i koszty budowy.
        </p>
      )
    }
    return null
  }

  const cur = currency
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(ok)
      await load()
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (st.applied.length) {
    return (
      <div className="space-y-2 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-medium">
            <FileSignature className="h-4 w-4 text-sky-700 dark:text-sky-400" /> Potrącenia rozpisane wg umowy
          </p>
          {canEdit && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (!window.confirm('Cofnąć rozpisanie? Potrącenia kosztów zostaną usunięte z wpłat.')) return
                run(
                  () => api(`/api/invoicing/deductions?source=${source}&id=${id}`, { method: 'DELETE' }),
                  'Cofnięto rozpisanie',
                )
              }}
            >
              <Undo2 className="mr-1 h-4 w-4" /> Cofnij
            </Button>
          )}
        </div>
        <ul className="space-y-0.5">
          {st.applied.map(l => (
            <li key={l.id} className="flex justify-between gap-3">
              <span className="min-w-0">
                {l.label}
                {l.due_date && <span className="text-xs text-muted-foreground"> · zwrot {l.due_date}</span>}
              </span>
              <span className="whitespace-nowrap tabular-nums">{fmt(l.amount, cur)}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3 border-t pt-1 font-medium">
            <span>Razem potrącono</span>
            <span className="tabular-nums">{fmt(st.appliedTotal, cur)}</span>
          </li>
        </ul>
        <p className="text-xs text-muted-foreground">
          Kaucje są w kaucji faktury (zwrot przez „Zwrot kaucji”), koszty budowy zaksięgowano jako potrącenie
          (kompensata).
        </p>
      </div>
    )
  }

  const lines: Line[] = st.expected.map((l, i) => ({
    ...l,
    amount: Number(String(amounts[i] ?? '').replace(',', '.')) || 0,
  }))
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100
  const shortfall = st.comparison.shortfall
  const rest = Math.round((shortfall - total) * 100) / 100
  const paidLess = st.hasPayments && shortfall > 0

  return (
    <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium">
          <FileSignature className="h-4 w-4 text-primary" />
          {paidLess ? `Wpłacono mniej o ${fmt(shortfall, cur)} — rozpisanie wg umowy` : 'Potrącenia wg umowy'}
          {st.contract?.contract_number && (
            <span className="font-normal text-muted-foreground">({st.contract.contract_number})</span>
          )}
        </p>
        {st.contract?.status !== 'confirmed' && (
          <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            umowa niezatwierdzona
          </span>
        )}
      </div>
      {st.expected.length === 0 ? (
        <p className="text-muted-foreground">Umowa nie przewiduje kaucji ani potrąceń.</p>
      ) : (
        <>
          <ul className="space-y-1">
            {lines.map((l, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3">
                <span className="min-w-0">
                  {l.label}
                  <span className="text-xs text-muted-foreground">
                    {' '}
                    · {KIND_SHORT[l.kind]}
                    {l.due_date ? `, zwrot ${l.due_date}` : ''}
                  </span>
                </span>
                {canEdit ? (
                  <Input
                    inputMode="decimal"
                    className="h-8 text-right tabular-nums"
                    value={amounts[i] ?? ''}
                    onChange={e => setAmounts(prev => prev.map((v, j) => (j === i ? e.target.value : v)))}
                    aria-label={l.label}
                  />
                ) : (
                  <span className="text-right tabular-nums">{fmt(l.amount, cur)}</span>
                )}
              </li>
            ))}
            <li className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3 border-t pt-1 font-medium">
              <span>Razem potrącenia</span>
              <span className="text-right tabular-nums">{fmt(total, cur)}</span>
            </li>
          </ul>
          {paidLess ? (
            Math.abs(rest) > 1 && (
              <p className={`text-xs ${rest > 0 ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'}`}>
                {rest > 0
                  ? `Umowa nie wyjaśnia ${fmt(rest, cur)} — ta kwota zostanie do zapłaty.`
                  : `Kontrahent potrącił o ${fmt(-rest, cur)} mniej, niż przewiduje umowa — popraw kwoty, jeśli trzeba.`}
              </p>
            )
          ) : (
            <p className="text-xs text-muted-foreground">
              Spodziewany przelew od kontrahenta:{' '}
              <span className="font-medium text-foreground">{fmt(st.expectedTransfer, cur)}</span>. Gdy wpłynie z
              wyciągu, rozpisanie zrobi się samo.
            </p>
          )}
          {canEdit && (
            <Button
              size="sm"
              disabled={busy || total <= 0}
              onClick={() =>
                run(
                  () =>
                    api('/api/invoicing/deductions', {
                      method: 'POST',
                      body: JSON.stringify({ source, id, lines: lines.filter(l => l.amount > 0) }),
                    }),
                  'Rozpisano potrącenia',
                )
              }
            >
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zastosuj rozpisanie
            </Button>
          )}
        </>
      )}
    </div>
  )
}
