'use client'

import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight, ChevronDown } from 'lucide-react'

/**
 * Kwoty na karcie rachunku (strona Rachunki firmy): duże Wpływy i Wydatki brutto, pod nimi netto i VAT
 * z faktur oraz kwota bez faktury (razem dają kwotę brutto), przelewy własne w jednej linii, a rozbicie i „bez faktury” pod „Szczegóły”.
 * Rachunek VAT pokazuje same kwoty, bez netto i VAT.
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
const fmt = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions)
const n = (v: number) => fmt.format(v)

function Tile({ label, total, split, currency, tone, icon }: { label: string; total: number; split?: MoneySplit; currency: string; tone: 'in' | 'out'; icon: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon} {label}
      </div>
      <div className={`mt-1 text-xl font-semibold tabular-nums leading-tight ${tone === 'in' ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
        {n(total)} <span className="text-sm font-normal text-muted-foreground">{currency}</span>
      </div>
      {split && (split.gross > 0.005 || split.unsplit > 0.005) && (
        <dl className="mt-1.5 grid grid-cols-[auto_auto] justify-start gap-x-3 text-xs tabular-nums text-muted-foreground" title="Netto i VAT z faktur, z którymi rozliczono operacje. Bez faktury: operacje, których nie da się rozbić. Razem dają kwotę wyżej.">
          {split.gross > 0.005 && (
            <>
              <dt>netto z faktur</dt>
              <dd className="text-right">{n(split.net)}</dd>
              <dt>VAT z faktur</dt>
              <dd className="text-right">{n(split.vat)}</dd>
            </>
          )}
          {split.unsplit > 0.005 && (
            <>
              <dt>bez faktury</dt>
              <dd className="text-right">{n(split.unsplit)}</dd>
            </>
          )}
        </dl>
      )}
    </div>
  )
}

export function AccountMoney({ kind, currency, stats }: { kind: 'main' | 'additional' | 'vat'; currency: string; stats: MoneyStats }) {
  const s = stats
  const withSplit = kind !== 'vat' && !!s.inBreak && !!s.outBreak
  const unsplit = withSplit ? s.inBreak!.unsplit + s.outBreak!.unsplit : 0
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Tile label="Wpływy" total={s.inflow} split={withSplit ? s.inBreak : undefined} currency={currency} tone="in" icon={<ArrowDownLeft className="h-3.5 w-3.5" />} />
        <Tile label="Wydatki" total={s.outflow} split={withSplit ? s.outBreak : undefined} currency={currency} tone="out" icon={<ArrowUpRight className="h-3.5 w-3.5" />} />
      </div>
      {(s.transfersIn > 0 || s.transfersOut > 0) && (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground" title="Przelewy między rachunkami firmy, nie są przychodem ani kosztem">
          <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
          <span>Przelewy własne:</span>
          {s.transfersIn > 0 && <span className="tabular-nums text-foreground">+{n(s.transfersIn)}</span>}
          {s.transfersIn > 0 && s.transfersOut > 0 && <span>/</span>}
          {s.transfersOut > 0 && <span className="tabular-nums text-foreground">−{n(s.transfersOut)}</span>}
        </div>
      )}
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
                  {([['Wpływy', s.inBreak!], ['Wydatki', s.outBreak!]] as const).map(([label, b]) => (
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
                {s.inBreak!.fromTitle + s.outBreak!.fromTitle > 0.005 ? ', a przy płatności podzielonej bez faktury z kwoty VAT w tytule przelewu' : ''}.
                {unsplit > 0.005 ? ' „Bez faktury” to operacje, których nie da się rozbić.' : ''}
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
