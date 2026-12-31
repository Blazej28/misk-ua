'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import type { AccountKind } from '@/lib/bank/accounts'
import type { MoneyStats } from '@/components/bank/account-money'
import type { BalanceHint } from '@/lib/bank/balance-check'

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
  /** saldo wyliczone (bank nie podaje salda): wyciągi + przeksięgowania z rachunku głównego jeszcze bez pary */
  mirror_estimate?: {
    amount: number
    real: number
    last: string | null
    mirrored: number
    mirroredSum: number
    through: string | null
  } | null
  /** te same liczby osobno w każdym roku (rok daty księgowania) */
  years?: Record<string, Stats>
  /** „Pokaż księgowej ten rachunek”: null = domyślnie wg formy firmy (tylko dla właściciela / administratora) */
  accountant_access?: boolean | null
  /** saldo z połączenia z bankiem wobec sumy operacji w MiSK */
  balance_check?: {
    /** saldo księgowe (porównywane z MiSK) */
    bank: number
    /** dostępne środki, jak w bankowości */
    available?: number
    /** blokady kart (operacje oczekujące) */
    pending?: number
    misk: number
    diff: number
    at: string
    currency: string
    first: string | null
    /** saldo otwarcia (na koniec dnia date) – kontrola liczy operacje po tym dniu */
    opening?: { amount: number; date: string; source?: string | null } | null
    /** limit kredytowy w rachunku (dostępne środki ponad saldo) */
    credit?: number
    /** przyczyny różnicy znalezione automatycznie */
    hints?: BalanceHint[]
    duplicatesExplain?: boolean
  } | null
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

const plDay = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
/** Podpis pod saldem wyliczonym: z czego jest i czego w nim nie widać. */
export function mirrorNote(e: NonNullable<Account['mirror_estimate']>): string {
  const base = e.last ? `Wyciągi tego rachunku do ${plDay(e.last)}` : 'Brak wyciągów tego rachunku'
  const plus = e.mirrored
    ? ` + ${e.mirrored} ${e.mirrored === 1 ? 'przeksięgowanie' : 'przeksięgowania'} VAT z rachunku głównego${e.through ? ` do ${plDay(e.through)}` : ''}`
    : ''
  return `${base}${plus}. Bank nie podaje salda tego rachunku przez połączenie. Liczą się też VAT-7 wysłane z rachunku głównego (bank pobiera VAT z tego rachunku). Nie widać tylko przelewów zleconych bezpośrednio z rachunku VAT – dojdą z jego wyciągiem.`
}

/** Saldo wg operacji w MiSK (wszystkie operacje rachunku) – gdy bank nie podaje salda, np. rachunek VAT w PKO. */
export const miskBalance = (s: { inflow: number; outflow: number; transfersIn: number; transfersOut: number }) =>
  Math.round((s.inflow + s.transfersIn - s.outflow - s.transfersOut) * 100) / 100

export const money = (v: number, c = 'UAH') =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c}`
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
  // Powrót do karty (np. po wgraniu wyciągu w innej karcie albo poprawce w Wyciągach): świeże salda i kontrola salda,
  // najwyżej raz na minutę
  const lastFocus = useRef(0)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastFocus.current < 60_000) return
      lastFocus.current = Date.now()
      load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])
  return { data, error, load }
}

const day = (iso: string) => new Date(iso).toLocaleDateString(APP_LOCALE)

/** Kontrola salda: saldo z banku (połączenie) wobec sumy operacji w MiSK, z przyczynami różnicy znalezionymi automatycznie. */
const nextDay = (d: string) => new Date(Date.parse(d.slice(0, 10)) + 86_400_000).toISOString().slice(0, 10)

/** Saldo na kafelku: saldo księgowe, a przy limicie kredytowym pod spodem dostępne środki (jak w bankowości). */
export function BankBalanceValue({
  c,
  size = 'lg',
}: {
  c: NonNullable<Account['balance_check']>
  size?: 'lg' | '2xl'
}) {
  const credit = c.credit ?? 0
  // Rachunek z limitem: na dużo to, co jest do dyspozycji (dostępne środki z limitem), a saldo księgowe
  // (często ujemne – wykorzystany limit) małym drukiem pod spodem
  return (
    <>
      <div className="text-xs text-muted-foreground">{credit ? 'Dostępne środki' : 'Saldo w banku'}</div>
      <div className={`${size === 'lg' ? 'text-lg' : 'text-2xl'} font-semibold tabular-nums`}>
        {money(c.available ?? c.bank, c.currency)}
      </div>
      {credit ? (
        <div
          className="text-[11px] text-muted-foreground"
          title="Dostępne środki = saldo + limit kredytowy w rachunku (bez blokad kart)"
        >
          saldo {money(c.bank, c.currency)} (limit {money(credit, c.currency)})
        </div>
      ) : null}
    </>
  )
}

export function BalanceCheckNote({
  c,
  onChanged,
  action,
}: {
  c: NonNullable<Account['balance_check']>
  onChanged?: () => void
  action?: ReactNode
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const pending = c.pending ?? 0
  const pendingNote =
    Math.abs(pending) >= 0.005
      ? ` Blokady kart (operacje oczekujące) ${money(Math.abs(pending), c.currency)} nie liczą się do porównania.`
      : ''
  const openingNote = c.opening ? (
    <p className="text-[11px] text-muted-foreground">
      Saldo otwarcia {money(c.opening.amount, c.currency)} na {day(c.opening.date)}
      {c.opening.source === 'bank' ? ' (z banku – bank udostępnił historię od następnego dnia)' : ''}. Kontrola liczy
      operacje od {day(nextDay(c.opening.date))}.
    </p>
  ) : null
  if (Math.abs(c.diff) < 0.005) {
    return (
      <div className="space-y-0.5">
        <p className="flex items-center gap-1.5 text-xs text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Zgodne z bankiem: saldo {money(c.bank, c.currency)} na {day(c.at)}.{pendingNote}
        </p>
        {openingNote}
      </div>
    )
  }
  const hints = c.hints ?? []
  const dups = hints.filter(h => h.kind === 'duplicate')
  const other = hints.filter(h => h.kind !== 'duplicate')
  const remove = async (h: BalanceHint) => {
    if (!h.tx_id || !h.twin_id) return
    setBusy(h.tx_id)
    try {
      await api(`/api/invoicing/bank/transactions/${h.tx_id}/duplicate?twin=${h.twin_id}`, { method: 'DELETE' })
      toast.success('Usunięto duplikat operacji')
      onChanged?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  // Gdy usunięcie dubli wyrównuje saldo co do grosza – wszystkie naraz (po kolei, każdy z kopią w bank_transactions_removed)
  const removeAll = async () => {
    const list = dups.filter(h => !h.matched && h.tx_id && h.twin_id)
    setBusy('all')
    let done = 0
    try {
      for (const h of list) {
        await api(`/api/invoicing/bank/transactions/${h.tx_id}/duplicate?twin=${h.twin_id}`, { method: 'DELETE' })
        done++
      }
      toast.success(`Usunięto duplikaty operacji: ${done}`)
    } catch (e) {
      toast.error(`${done ? `Usunięto ${done} z ${list.length}. ` : ''}${(e as Error).message}`)
    } finally {
      setBusy(null)
      onChanged?.()
    }
  }
  return (
    <div className="space-y-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
      <p className="flex items-center gap-1.5 font-medium">
        <AlertTriangle className="h-3.5 w-3.5" />
        Nie zgadza się z bankiem o {money(Math.abs(c.diff), c.currency)}
      </p>
      <p>
        {Math.abs(pending) >= 0.005 || c.credit ? 'Saldo księgowe w banku' : 'Saldo w banku'}{' '}
        {money(c.bank, c.currency)}, w MiSK {money(c.misk, c.currency)} (na {day(c.at)}).{pendingNote}
      </p>
      {openingNote}
      {dups.length > 0 && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 font-medium">
              {c.duplicatesExplain
                ? 'Przyczyna – operacje zapisane dwa razy (usunięcie wyrówna saldo co do grosza):'
                : 'Możliwe duplikaty do sprawdzenia:'}
            </p>
            {c.duplicatesExplain && onChanged && dups.filter(h => !h.matched).length > 1 && (
              <button
                type="button"
                disabled={!!busy}
                onClick={removeAll}
                className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-1.5 py-0.5 text-[11px] font-medium hover:bg-red-100 disabled:opacity-50"
              >
                {busy === 'all' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />} Usuń
                wszystkie duplikaty ({dups.filter(h => !h.matched).length})
              </button>
            )}
          </div>
          <ul className="space-y-1">
            {dups.map(h => (
              <li key={h.tx_id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">{h.text}</span>
                {h.matched ? (
                  <span className="text-[11px]">rozliczona – najpierw cofnij dopasowanie</span>
                ) : (
                  onChanged && (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => remove(h)}
                      className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-1.5 py-0.5 text-[11px] hover:bg-red-100 disabled:opacity-50"
                    >
                      {busy === h.tx_id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}{' '}
                      Usuń duplikat
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {other.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4">
          {other.map((h, i) => (
            <li key={i}>{h.text}</li>
          ))}
        </ul>
      )}
      {!hints.length && (
        <p>
          Brakuje albo jest za dużo operacji
          {c.first ? `, albo rachunek miał saldo przed pierwszą operacją w MiSK (${day(c.first)})` : ''}. Wgraj historię
          rachunku z banku za cały okres – istniejących operacji nie zdubluje.
        </p>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  )
}
