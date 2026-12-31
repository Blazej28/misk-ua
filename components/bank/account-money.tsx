'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState } from 'react'
import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight, ChevronDown } from 'lucide-react'

/**
 * Kwoty na karcie rachunku (strona Rachunki firmy): duże Wpływy i Wydatki brutto, pod nimi netto i VAT
 * z faktur, kwota bez faktury i przelewy własne (razem dają kwotę jak w wyciągu z banku), a rozbicie i „bez faktury” pod „Szczegóły”.
 * Rachunek VAT pokazuje same kwoty, bez netto i VAT.
 * Okres („Łącznie” albo rok) wybiera jeden przełącznik na górze strony (PeriodSwitch) – dla wszystkich rachunków naraz.
 */

export interface MoneySplit {
  net: number
  vat: number
  gross: number
  unsplit: number
  fromTitle: number
}

export interface MoneyStats {
  count: number
  inflow: number
  outflow: number
  transfersIn: number
  transfersOut: number
  first: string | null
  last: string | null
  imports: number
  inBreak?: MoneySplit
  outBreak?: MoneySplit
}

// useGrouping 'always': 8 202,40 zamiast 8202,40, żeby kolumna kwot była równa
const fmt = new Intl.NumberFormat(APP_LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
} as Intl.NumberFormatOptions)
const n = (v: number) => fmt.format(v)

function Tile({
  label,
  total,
  split,
  own,
  currency,
  tone,
  icon,
}: {
  label: string
  total: number
  split?: MoneySplit
  own: number
  currency: string
  tone: 'in' | 'out'
  icon: React.ReactNode
}) {
  // Kwota jak w banku (suma uznań / obciążeń): operacje + przelewy własne; pod nią rozbicie, które sumuje się do niej co do grosza
  const unsplit = split ? split.unsplit : total
  const showSplit = (split && split.gross > 0.005) || own > 0.005
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon} {label}
      </div>
      <div
        className={`mt-1 text-xl font-semibold tabular-nums leading-tight ${tone === 'in' ? 'text-emerald-700 dark:text-emerald-400' : ''}`}
      >
        {n(total + own)} <span className="text-sm font-normal text-muted-foreground">{currency}</span>
      </div>
      {(showSplit || (!!split && unsplit > 0.005)) && (
        <dl
          className="mt-1.5 grid grid-cols-[auto_auto] justify-start gap-x-3 text-xs tabular-nums text-muted-foreground"
          title="Netto i VAT z faktur, z którymi rozliczono operacje. Bez faktury: operacje, których nie da się rozbić. Przelewy własne: między rachunkami firmy (nie przychód ani koszt). Razem dają kwotę wyżej — tak jak w wyciągu z banku."
        >
          {split && split.gross > 0.005 && (
            <>
              <dt>netto z faktur</dt>
              <dd className="text-right">{n(split.net)}</dd>
              <dt>VAT z faktur</dt>
              <dd className="text-right">{n(split.vat)}</dd>
            </>
          )}
          {unsplit > 0.005 && (
            <>
              <dt>{split ? 'bez faktury' : 'operacje'}</dt>
              <dd className="text-right">{n(unsplit)}</dd>
            </>
          )}
          {own > 0.005 && (
            <>
              <dt className="flex items-center gap-1">
                <ArrowRightLeft className="h-3 w-3" /> przelewy własne
              </dt>
              <dd className="text-right">{n(own)}</dd>
            </>
          )}
        </dl>
      )}
    </div>
  )
}

const pill = 'h-7 rounded-full border px-2.5 text-xs transition-colors'
const pillOn = 'border-primary bg-primary text-primary-foreground'
const pillOff = 'border-input bg-transparent text-muted-foreground hover:text-foreground'

/** Okres kwot: 'all' = cała historia, albo rok „2026”. */
export type MoneyPeriod = string

/** Lata z operacjami ze wszystkich rachunków (najnowsze pierwsze) i domyślny okres: bieżący rok, gdy ma operacje. */
export function periodChoices(yearsList: (Record<string, MoneyStats> | undefined)[]): {
  years: string[]
  initial: MoneyPeriod
} {
  const years = [...new Set(yearsList.flatMap(y => Object.keys(y ?? {})))].sort((a, b) => b.localeCompare(a))
  const thisYear = String(new Date().getFullYear())
  return { years, initial: years.includes(thisYear) ? thisYear : 'all' }
}

/**
 * Jeden przełącznik okresu dla całej strony Rachunki firmy (obok tytułu): „Łącznie” albo rok (domyślnie bieżący).
 * Zmienia kwoty na wszystkich kartach rachunków naraz.
 */
export function PeriodSwitch({
  years,
  value,
  onChange,
}: {
  years: string[]
  value: MoneyPeriod
  onChange: (v: MoneyPeriod) => void
}) {
  const thisYear = String(new Date().getFullYear())
  // Ostatnio wybrany rok (po „Łącznie” wraca ten sam); lata przychodzą dopiero po wczytaniu danych
  const [picked, setYear] = useState('')
  if (!years.length) return null
  const all = value === 'all'
  const year = !all ? value : picked || (years.includes(thisYear) ? thisYear : years[0])
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Okres" title="Okres dla wszystkich rachunków">
      <button
        type="button"
        className={`${pill} ${all ? pillOn : pillOff}`}
        onClick={() => onChange('all')}
        aria-pressed={all}
      >
        Łącznie
      </button>
      <select
        className={`${pill} cursor-pointer ${!all ? pillOn : pillOff}`}
        value={year}
        onClick={() => onChange(year)}
        onChange={e => {
          setYear(e.target.value)
          onChange(e.target.value)
        }}
        aria-label="Rok"
        title="Kliknij, żeby wybrać inny rok"
      >
        {years.map(y => (
          <option key={y} value={y} className="bg-background text-foreground">
            {y === thisYear ? `${y} (bieżący)` : y}
          </option>
        ))}
      </select>
    </div>
  )
}

export function AccountMoney({
  kind,
  currency,
  stats,
  years,
  period = 'all',
}: {
  kind: 'main' | 'additional' | 'vat'
  currency: string
  stats: MoneyStats
  years?: Record<string, MoneyStats>
  /** okres z przełącznika na górze strony */ period?: MoneyPeriod
}) {
  // Rok bez operacji na tym rachunku: zera, a nie cała historia
  const empty: MoneyStats = {
    count: 0,
    inflow: 0,
    outflow: 0,
    transfersIn: 0,
    transfersOut: 0,
    first: null,
    last: null,
    imports: 0,
  }
  const s = period === 'all' ? stats : (years?.[period] ?? empty)
  const withSplit = kind !== 'vat' && !!s.inBreak && !!s.outBreak
  const unsplit = withSplit ? s.inBreak!.unsplit + s.outBreak!.unsplit : 0
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Tile
          label="Wpływy"
          total={s.inflow}
          own={s.transfersIn}
          split={withSplit ? s.inBreak : undefined}
          currency={currency}
          tone="in"
          icon={<ArrowDownLeft className="h-3.5 w-3.5" />}
        />
        <Tile
          label="Wydatki"
          total={s.outflow}
          own={s.transfersOut}
          split={withSplit ? s.outBreak : undefined}
          currency={currency}
          tone="out"
          icon={<ArrowUpRight className="h-3.5 w-3.5" />}
        />
      </div>
      {(withSplit || s.count > 0) && (
        <details className="group text-xs text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-1 select-none hover:text-foreground">
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /> Szczegóły
          </summary>
          <div className="mt-2 space-y-2">
            {withSplit && (
              <table className="w-full tabular-nums">
                <thead>
                  <tr>
                    <th className="text-left font-normal" />
                    <th className="text-right font-normal">Netto</th>
                    <th className="text-right font-normal">VAT</th>
                    <th className="text-right font-normal">Brutto</th>
                    <th className="text-right font-normal">Bez faktury</th>
                  </tr>
                </thead>
                <tbody className="text-foreground">
                  {(
                    [
                      ['Wpływy', s.inBreak!],
                      ['Wydatki', s.outBreak!],
                    ] as const
                  ).map(([label, b]) => (
                    <tr key={label}>
                      <td className="py-0.5 text-muted-foreground">{label}</td>
                      <td className="py-0.5 text-right">{n(b.net)}</td>
                      <td className="py-0.5 text-right">{n(b.vat)}</td>
                      <td className="py-0.5 text-right">{n(b.gross)}</td>
                      <td className="py-0.5 text-right">{n(b.unsplit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {withSplit && (
              <p>
                Netto i VAT z faktur, z którymi rozliczono operacje
                {s.inBreak!.fromTitle + s.outBreak!.fromTitle > 0.005
                  ? ', a przy płatności podzielonej bez faktury z kwoty VAT w tytule przelewu'
                  : ''}
                .{unsplit > 0.005 ? ' „Bez faktury” to operacje, których nie da się rozbić.' : ''}
              </p>
            )}
            {s.count > 0 && (
              <p>
                {s.count} operacji, {s.first} – {s.last}
                {s.imports ? ` · wyciągów: ${s.imports}` : ''}
              </p>
            )}
          </div>
        </details>
      )}
    </div>
  )
}
