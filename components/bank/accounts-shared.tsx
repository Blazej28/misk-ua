'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { api } from '@/components/invoicing/api'
import type { AccountKind } from '@/lib/bank/accounts'
import type { MoneyStats } from '@/components/bank/account-money'

/** Wspólne typy i elementy ekranów Rachunki firmy, szczegółów rachunku i Integracje → Bank. */

export type Stats = MoneyStats & { lastImport: string | null }

export interface Account {
  id: string
  name: string | null
  account_number: string
  bank_name: string | null
  currency: string
  is_default: boolean
  kind: AccountKind
  source: 'manual' | 'statement' | 'detected' | 'open_banking'
  status: 'active' | 'rejected'
  check: { valid: boolean; bank: string | null; problem: string | null }
  stats: Stats
  /** te same liczby osobno w każdym roku (rok daty księgowania) */
  years?: Record<string, Stats>
  /** „Pokaż księgowej ten rachunek”: null = domyślnie wg formy firmy (tylko dla właściciela / administratora) */
  accountant_access?: boolean | null
  /** saldo z połączenia z bankiem wobec sumy operacji w MiSK */
  balance_check?: { bank: number; misk: number; diff: number; at: string; currency: string; first: string | null } | null
}

export interface Flow {
  id: string
  paired_tx_id: string | null
  kind: 'own' | 'vat'
  manual: boolean
  date: string
  pair_date: string | null
  amount: number
  currency: string
  from_account_id: string | null
  to_account_id: string | null
  missing_side: 'from' | 'to' | null
  title: string | null
}

export interface Overview {
  accounts: Account[]
  flows: Flow[]
  flow_count: number
  unassigned: number
  invalid_counterparty: number
  /** właściciel / administrator: może udostępniać rachunki księgowej */
  can_share_with_accountant?: boolean
  /** ustawienie domyślne firmy: czy księgowa widzi rachunki bez wyboru właściciela (pełna księgowość – tak, JDG – nie) */
  accountant_default?: boolean | null
  /** księgowa: ile rachunków właściciel przed nią ukrył */
  hidden_from_accountant?: number
}

/** Księgowa: informacja, że część rachunków (saldo i wyciągi) jest ukryta przez właściciela firmy. */
export function AccountantHiddenNote({ count, any }: { count: number; any: boolean }) {
  if (!count && any) return null
  return (
    <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
      {any
        ? `Właściciel firmy nie udostępnił Ci ${count === 1 ? 'jednego rachunku' : `${count} rachunków`} – nie widzisz ich salda ani wyciągów.`
        : 'Właściciel firmy nie udostępnił Ci rachunków bankowych – nie widzisz sald ani wyciągów.'}{' '}
      {'Właściciel może to zmienić w szczegółach rachunku: Ustawienia rachunku → Pokaż księgowej ten rachunek.'}
    </p>
  )
}

export const SOURCE_LABEL: Record<Account['source'], string> = {
  manual: 'dodany ręcznie',
  statement: 'dodany z wyciągu',
  detected: 'rozpoznany w operacjach',
  open_banking: 'połączony z bankiem',
}
export const KINDS: AccountKind[] = ['main', 'additional', 'vat']
const KIND_ORDER: Record<AccountKind, number> = { main: 0, additional: 1, vat: 2 }
export const byKind = (a: Account, b: Account) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]

export const money = (v: number, c = 'UAH') => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
export const selectCls = 'h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

/** Skrócony numer jak w bankowości: „89 (...) 1189 8196”. */
export function shortAccount(nr: string): string {
  const d = nr.replace(/\s+/g, '')
  if (d.length < 12) return d
  const head = /^[A-Z]{2}/.test(d) ? d.slice(0, 4) : d.slice(0, 2)
  const tail = d.slice(-8)
  return `${head} (...) ${tail.slice(0, 4)} ${tail.slice(4)}`
}

/** Rachunki firmy z podsumowaniem; odpowiedź dla poprzedniej firmy (przełączenie w trakcie) jest pomijana. */
export function useBankOverview(cid: string | undefined) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const current = useRef(cid)
  current.current = cid
  useEffect(() => {
    setData(null)
  }, [cid])
  const load = useCallback(async () => {
    if (!cid) return
    try {
      const r = await api<Overview>(`/api/invoicing/bank/accounts?company_id=${cid}`)
      if (current.current !== cid) return
      setData(r)
      setError(null)
    } catch (e) {
      if (current.current !== cid) return
      setError((e as Error).message)
    }
  }, [cid])
  useEffect(() => {
    load()
  }, [load])
  return { data, error, load }
}

const day = (iso: string) => new Date(iso).toLocaleDateString('pl-PL')

/** Kontrola salda: saldo z banku (połączenie) wobec sumy operacji w MiSK. */
export function BalanceCheckNote({ c }: { c: NonNullable<Account['balance_check']> }) {
  if (Math.abs(c.diff) < 0.005) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Zgodne z bankiem: saldo {money(c.bank, c.currency)} na {day(c.at)}
      </p>
    )
  }
  return (
    <div className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
      <p className="flex items-center gap-1.5 font-medium">
        <AlertTriangle className="h-3.5 w-3.5" />
        Nie zgadza się z bankiem o {money(Math.abs(c.diff), c.currency)}
      </p>
      <p className="mt-1">
        Saldo w banku {money(c.bank, c.currency)}, w MiSK {money(c.misk, c.currency)} (na {day(c.at)}). Brakuje albo jest za dużo operacji
        {c.first ? `, albo rachunek miał saldo przed pierwszą operacją w MiSK (${day(c.first)})` : ''}. Wgraj historię rachunku z banku za cały okres – istniejących operacji nie zdubluje.
      </p>
    </div>
  )
}
