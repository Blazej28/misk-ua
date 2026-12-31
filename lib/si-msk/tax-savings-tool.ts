import { tool } from 'ai'
import { z } from 'zod'
import { buildSavings, savingsText } from '@/lib/tax-savings/core'
import { loadSavingsFacts } from '@/lib/tax-savings/server'
import { canView, type Permission } from '@/lib/team'

/**
 * „Jak mogę płacić mniej podatków?” dla właściciela i księgowej: sprawdza dane firmy i zwraca gotowe wskazówki
 * z kwotami i podstawą prawną (lib/tax-savings). Tylko odczyt. Dostępne z uprawnieniem do podatków.
 */
export function taxSavingsTool(o: {
  companyId: string
  role: string | null
  permissions: readonly Permission[]
  isSuperAdmin: boolean
  missing: string[]
}) {
  const sees = (area: 'bank' | 'documents') => o.isSuperAdmin || canView(o.role, o.permissions, area)
  return tool({
    description:
      'Sprawdza dane tej firmy i mówi, jak legalnie płacić mniej podatków i składek: tańsza forma opodatkowania, wydatki bez faktury, ZUS, IKZE, auta, ulgi, VAT od niezapłaconych faktur, wypłaty ze spółki. Tylko odczyt. ' +
      'Użyj przy „jak płacić mniej podatków”, „jak obniżyć ZUS”, „optymalizacja”, „co jeszcze wrzucić w koszty”, „czy księgować więcej paragonów”, „na co zwracać uwagę”, i ponownie, gdy osoba odpowie na Twoje pytanie (małżonek, dzieci, prognoza). ' +
      'Odpowiedź: najwyżej 3 najważniejsze wskazówki, najpierw z kwotą, przy każdej грн i podstawa prawna. Zawsze jedno zdanie o kosztach (ile daje 1000 грн kosztu w tej formie i że tylko firmowe wydatki). ' +
      'Na końcu jedno pytanie z listy i zdanie, że przed zmianą trzeba to potwierdzić z księgową. Kwoty podawaj tylko z wyniku, nie licz sama i nie sumuj. Nie zachęcaj do prywatnych zakupów na firmę ani do pozornych umów.',
    inputSchema: z.object({
      przychod: z
        .number()
        .nonnegative()
        .optional()
        .nullable()
        .describe('Prognoza rocznego przychodu netto w грн, tylko gdy padła w rozmowie'),
      koszty: z
        .number()
        .nonnegative()
        .optional()
        .nullable()
        .describe('Prognoza rocznych kosztów netto w грн, tylko gdy padła w rozmowie'),
      dochod_malzonka: z
        .number()
        .nonnegative()
        .optional()
        .nullable()
        .describe('Roczny dochód małżonka w грн (0 = nie pracuje), tylko gdy padł w rozmowie; bez ślubu zostaw puste'),
      dzieci: z
        .number()
        .int()
        .min(0)
        .max(15)
        .optional()
        .nullable()
        .describe('Liczba dzieci na utrzymaniu, tylko gdy padła w rozmowie'),
    }),
    execute: async ({ przychod, koszty, dochod_malzonka, dzieci }) => {
      try {
        const facts = await loadSavingsFacts({
          companyId: o.companyId,
          role: o.isSuperAdmin ? null : o.role,
          bank: sees('bank'),
          costs: sees('documents'),
          revenue: przychod ?? null,
          costsForecast: koszty ?? null,
        })
        if (!facts) return 'brak danych – nie znaleziono firmy'
        return savingsText(facts, buildSavings(facts, { spouseIncome: dochod_malzonka, children: dzieci }))
      } catch (e) {
        o.missing.push(`Jak płacić mniej podatków: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się teraz sprawdzić, jak obniżyć podatki'
      }
    },
  })
}
