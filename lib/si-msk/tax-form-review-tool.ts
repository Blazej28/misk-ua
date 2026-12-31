import { tool } from 'ai'
import { z } from 'zod'
import { APP_LOCALE } from '@/lib/country'
import { COMPANY_TAX_FORM_LABELS } from '@/lib/tax-forms'
import { reviewSummary } from '@/lib/tax-form-review/core'
import { ReviewsNotReady, runAndSaveReview } from '@/lib/tax-form-review/server'

/**
 * MiSKa dla księgowej: „sprawdź, czy ten klient ma najlepszą formę opodatkowania”. Liczy wszystkie formy dostępne
 * dla formy prawnej firmy (dane z księgi z 12 miesięcy albo prognoza podana w rozmowie) i ZAPISUJE wynik w historii
 * przeglądu (Panel biura → „Przegląd form opodatkowania”). Nie zmienia formy w danych firmy – to rekomendacja.
 */
export function taxFormReviewTool(o: { companyId: string; userId: string; missing: string[] }) {
  return tool({
    description:
      'Sprawdza, czy ta firma (klient księgowej) ma najkorzystniejszą formę opodatkowania (skala, liniowy, ryczałt, CIT 9%/19%, estoński CIT, IP Box), ' +
      'i zapisuje rekomendację w historii przeglądu form opodatkowania. Użyj przy „czy klient ma dobrą formę opodatkowania”, „czy opłaca się ryczałt/liniowy”, ' +
      '„sprawdź formę opodatkowania”. Kwoty roczne, orientacyjne. Odpowiedz: rekomendacja i roczna różnica w грн, 2–3 powody, na co uważać, ' +
      'i że decyzję podejmuje księgowa z klientem (MiSKa nic nie zmienia w danych firmy). Podaj link do przeglądu.',
    inputSchema: z.object({
      przychod: z
        .number()
        .optional()
        .nullable()
        .describe('Prognoza rocznego przychodu w грн, tylko gdy padła w rozmowie'),
      koszty: z.number().optional().nullable().describe('Prognoza rocznych kosztów w грн, tylko gdy padła w rozmowie'),
    }),
    execute: async ({ przychod, koszty }) => {
      try {
        const out = await runAndSaveReview({
          companyId: o.companyId,
          userId: o.userId,
          source: 'miska',
          overrides: { revenue: przychod ?? null, costs: koszty ?? null },
        })
        if (!out) return 'brak danych – nie znaleziono firmy'
        const zl = (n: number) => `${Math.round(n).toLocaleString(APP_LOCALE)} грн`
        const { analysis, draft } = out
        return [
          reviewSummary(draft),
          `Obecna forma: ${COMPANY_TAX_FORM_LABELS[draft.current_form]}. Przychód ${zl(draft.revenue)}, koszty ${zl(draft.costs)} (${analysis.dataSource.months} z 12 mies. z zapisami w księdze).`,
          'Wyliczenia (podatek / zdrowotna / dywidenda / razem):',
          ...draft.options.map(
            x =>
              `- ${x.label}${x.available ? '' : ' [niedostępna]'}: ${zl(x.incomeTax)} / ${zl(x.health)} / ${zl(x.dividendTax)} / razem ${zl(x.total)}${x.note ? ` (${x.note})` : ''}`,
          ),
          'Zapisano w historii: Panel biura → „Przegląd form opodatkowania” (/companies/forma-opodatkowania). Gdy klient zmieni formę, program dopisze wynik sam.',
        ].join('\n')
      } catch (e) {
        if (e instanceof ReviewsNotReady) return e.message
        o.missing.push(`Forma opodatkowania: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się policzyć formy opodatkowania'
      }
    },
  })
}
