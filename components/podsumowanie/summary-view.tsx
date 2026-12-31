'use client'

import { ownerReport, summarySections, money, type SummaryInput } from '@/lib/podsumowanie/core'

/** Treść podsumowania miesiąca (podgląd w oknie i strona do druku). */
export function SummaryView({ s }: { s: SummaryInput }) {
  const { result, toPay, paid, total } = summarySections(s)
  const owner = ownerReport(s)
  const TONE = {
    ok: 'text-emerald-700 dark:text-emerald-300',
    warn: 'text-amber-700 dark:text-amber-300',
    neutral: '',
  } as const
  const Row = ({ label, value, note }: { label: string; value: string; note?: string }) => (
    <div className="flex items-baseline justify-between gap-4 border-b py-1.5 text-sm last:border-0">
      <span>
        {label}
        {note && <span className="block text-xs text-muted-foreground">{note}</span>}
      </span>
      <span className="shrink-0 font-medium tabular-nums">{value}</span>
    </div>
  )
  return (
    <div className="space-y-5">
      <div>
        <div className="text-xs uppercase tracking-wide text-muted-foreground">Podsumowanie miesiąca</div>
        <div className="text-xl font-semibold">
          {s.companyName} · {s.monthLabel}
        </div>
        {!s.closed && (
          <div className="mt-1 text-xs text-amber-700">
            Miesiąc nie jest jeszcze zamknięty – kwoty mogą się zmienić, gdy dojdą brakujące dokumenty.
          </div>
        )}
      </div>
      <section aria-label="W skrócie" className="space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {owner.numbers.map(n => (
            <div key={n.key} className="min-w-0 rounded-lg border bg-muted/30 p-2.5">
              <div className="text-xs text-muted-foreground">{n.label}</div>
              <div className={`break-words text-base font-semibold tabular-nums ${TONE[n.tone]}`}>{n.value}</div>
              {n.note && <div className="text-[11px] leading-tight text-muted-foreground">{n.note}</div>}
            </div>
          ))}
        </div>
        <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span className="font-semibold">Rada: </span>
          {owner.advice}
        </p>
      </section>
      {result.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">Wynik miesiąca</h3>
          {result.map(r => (
            <Row key={r.label} {...r} />
          ))}
        </section>
      )}
      <section>
        <h3 className="mb-1 text-sm font-semibold">Do zapłaty{toPay.length ? ` (razem ${money(total)})` : ''}</h3>
        {toPay.length ? (
          toPay.map(r => <Row key={r.label + r.note} {...r} />)
        ) : (
          <div className="text-sm text-muted-foreground">
            {s.obligations.length
              ? 'Wszystkie podatki i składki za ten miesiąc są zapłacone.'
              : 'Kwoty podatków i ZUS nie są jeszcze wpisane.'}
          </div>
        )}
        {paid.length > 0 && toPay.length > 0 && (
          <div className="mt-1 text-xs text-muted-foreground">Już zapłacone: {paid.map(p => p.label).join(', ')}.</div>
        )}
      </section>
      {s.missing.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">Czego jeszcze brakuje ({s.missing.length})</h3>
          <ul className="list-disc pl-5 text-sm">
            {s.missing.map((m, i) => (
              <li key={i}>
                {m.description}
                {m.amount != null ? ` (${money(m.amount)})` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
