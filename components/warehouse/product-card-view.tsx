'use client'

import { APP_LOCALE } from '@/lib/country'
import Link from 'next/link'
import { productCard } from '@/lib/warehouse/product-card'
import type { WarehouseMove } from '@/lib/warehouse/store'
import { cn } from '@/lib/utils'

const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 3 })

/** Karta produktu: ceny zakupu w czasie, dostawcy, opisy z faktur i zużycie. */
export function ProductCardView({
  moves,
  unit,
  aliases,
}: {
  moves: WarehouseMove[]
  unit: string
  aliases?: string[]
}) {
  const c = productCard(moves)
  const maxMonth = Math.max(1, ...c.byMonth.map(m => m.qty))
  const descriptions = [...new Set([...(aliases ?? []), ...c.descriptions])]
  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-2 sm:grid-cols-4">
        {[
          [
            'Cena min / max',
            c.minPrice != null ? `${money(c.minPrice)} – ${money(c.maxPrice ?? c.minPrice)} грн` : '—',
          ],
          ['Średnia cena', c.avgPrice != null ? `${money(c.avgPrice)} грн/${unit}` : '—'],
          [
            'Zmiana ceny',
            c.priceChangePct != null
              ? `${c.priceChangePct > 0 ? '+' : ''}${c.priceChangePct.toLocaleString(APP_LOCALE)}%`
              : '—',
          ],
          ['Zużycie / mies.', c.monthlyAvg != null ? `${qty(c.monthlyAvg)} ${unit}` : '—'],
        ].map(([k, v]) => (
          <div key={k} className="rounded-md border p-2">
            <div className="text-[11px] text-muted-foreground">{k}</div>
            <div
              className={cn(
                'font-semibold tabular-nums',
                k === 'Zmiana ceny' && (c.priceChangePct ?? 0) > 0 && 'text-red-600 dark:text-red-400',
              )}
            >
              {v}
            </div>
          </div>
        ))}
      </div>

      {c.prices.length > 0 && (
        <section>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ceny zakupu</h4>
          <div className="divide-y rounded-md border">
            {c.prices.slice(0, 12).map((p, i) => (
              <div key={i} className="flex flex-wrap items-baseline gap-x-3 px-2 py-1.5">
                <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{p.date}</span>
                <span className="w-28 shrink-0 font-medium tabular-nums">
                  {money(p.price)} грн/{unit}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {qty(p.qty)} {unit} · {p.seller ?? 'dostawca nieznany'}
                  {p.invoice_id && (
                    <>
                      {' · '}
                      <Link href={`/ksef/${p.invoice_id}`} className="underline underline-offset-2">
                        {p.invoice ?? 'faktura'}
                      </Link>
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {c.suppliers.length > 0 && (
        <section>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Gdzie kupowany</h4>
          <div className="divide-y rounded-md border">
            {c.suppliers.map(s => (
              <div key={s.seller} className="flex flex-wrap items-baseline gap-x-3 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate font-medium">{s.seller}</span>
                <span className="text-muted-foreground tabular-nums">
                  {s.purchases}× · {qty(s.qty)} {unit}
                  {s.avg_price != null && ` · śr. ${money(s.avg_price)} грн`}
                  {s.last_price != null && ` · ostatnio ${money(s.last_price)} грн`} · {s.last_date}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Zużycie</h4>
        {c.issuedTotal === 0 ? (
          <p className="text-muted-foreground">Jeszcze nie wydawano.</p>
        ) : (
          <div className="space-y-2">
            <p className="tabular-nums">
              Wydano łącznie {qty(c.issuedTotal)} {unit}, w ostatnich 12 miesiącach {qty(c.issued12m)} {unit}.
            </p>
            <div className="flex h-16 items-end gap-1" aria-label="Wydania w miesiącach">
              {c.byMonth.slice(-12).map(m => (
                <div
                  key={m.month}
                  className="flex flex-1 flex-col items-center gap-0.5"
                  title={`${m.month}: ${qty(m.qty)} ${unit}`}
                >
                  <div
                    className="w-full rounded-sm bg-amber-500/70"
                    style={{ height: `${Math.max(4, (m.qty / maxMonth) * 48)}px` }}
                  />
                  <span className="text-[9px] text-muted-foreground">{m.month.slice(5)}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {c.byTarget.slice(0, 8).map(t => (
                <span key={t.target} className="rounded-full border px-2 py-0.5 text-xs">
                  {t.target}: {qty(t.qty)} {unit}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {descriptions.length > 1 && (
        <section>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Opisy na fakturach (ten sam produkt)
          </h4>
          <ul className="list-disc pl-5 text-muted-foreground">
            {descriptions.slice(0, 10).map(d => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
