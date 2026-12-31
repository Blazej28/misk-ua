'use client'

import { APP_LOCALE } from '@/lib/country'
import { Badge } from '@/components/ui/badge'
import { COMPANY_TAX_FORM_SHORT, normalizeTaxForm } from '@/lib/tax-forms'
import { OUTCOME_LABELS, STATUS_LABELS, VERDICT_LABELS, type ReviewRow } from '@/lib/tax-form-review/core'

const zl = (n: number | null | undefined) => `${Math.round(Number(n ?? 0)).toLocaleString(APP_LOCALE)} грн`
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(APP_LOCALE) : '')

export const SOURCE_LABELS: Record<string, string> = {
  reczne: 'zapisane przez księgową',
  wszyscy: 'przegląd wszystkich klientów',
  miska: 'z czatu MiSKi',
}

/** Znaczek wyniku rekomendacji (lista klientów i historia). */
export function ReviewBadge({ r }: { r: Pick<ReviewRow, 'verdict' | 'status' | 'outcome'> }) {
  if (r.status === 'zmieniona')
    return (
      <Badge
        className={r.outcome === 'zgodnie' ? 'bg-emerald-700 hover:bg-emerald-800' : ''}
        variant={r.outcome === 'zgodnie' ? 'default' : 'secondary'}
      >
        {r.outcome ? OUTCOME_LABELS[r.outcome] : STATUS_LABELS.zmieniona}
      </Badge>
    )
  if (r.verdict === 'zmiana')
    return (
      <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
        {STATUS_LABELS[r.status]}
      </Badge>
    )
  return <Badge variant="outline">{VERDICT_LABELS[r.verdict]}</Badge>
}

/** Historia rekomendacji MiSKi dla jednej firmy: kiedy MiSKa co wyliczyła i co potem zrobił klient. */
export function TaxFormReviewHistory({ reviews }: { reviews: ReviewRow[] }) {
  if (!reviews.length)
    return <p className="text-xs text-muted-foreground">Jeszcze nie ma zapisanych sprawdzeń tej firmy.</p>
  return (
    <ul className="space-y-2">
      {reviews.map(r => (
        <li key={r.id} className={`rounded-md border p-2 text-sm ${r.status === 'nieaktualna' ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{day(r.created_at)}</span>
            <span className="text-xs text-muted-foreground">({SOURCE_LABELS[r.source] ?? r.source})</span>
            <ReviewBadge r={r} />
          </div>
          <p className="mt-1">
            {r.verdict === 'zmiana' ? (
              <>
                MiSKa proponowała <b>{r.recommended_label}</b> zamiast „
                {COMPANY_TAX_FORM_SHORT[normalizeTaxForm(r.current_form)]}” – ok. <b>{zl(r.savings)}</b> rocznie mniej.
              </>
            ) : (
              <>
                {VERDICT_LABELS[r.verdict]} (forma: {COMPANY_TAX_FORM_SHORT[normalizeTaxForm(r.current_form)]}).
              </>
            )}{' '}
            <span className="text-xs text-muted-foreground">
              Przychód {zl(r.revenue)}, koszty {zl(r.costs)}, {r.months_with_data ?? 0} mies. z zapisami.
            </span>
          </p>
          {r.status === 'zmieniona' && r.changed_to && (
            <p className="text-xs">
              {day(r.changed_at)}: klient zmienił formę na {COMPANY_TAX_FORM_SHORT[normalizeTaxForm(r.changed_to)]}.
            </p>
          )}
          {r.status_note && <p className="text-xs text-muted-foreground">Notatka: {r.status_note}</p>}
          {r.ai_text && (
            <details className="mt-1 text-xs">
              <summary className="cursor-pointer text-muted-foreground">Komentarz AI</summary>
              <div className="whitespace-pre-wrap pt-1">{r.ai_text}</div>
            </details>
          )}
        </li>
      ))}
    </ul>
  )
}
