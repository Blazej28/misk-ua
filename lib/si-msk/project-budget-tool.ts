import { tool } from 'ai'
import { z } from 'zod'
import { budgetAnswer } from '@/lib/construction/server'

/**
 * MiSKa: budżet projektu (pakiet budowlany) – „ile zostało na elektrykę?”, „czy Osiedle Lipowe mieści się w budżecie?”.
 * Tylko odczyt. Firma z sesji. Plik identyczny w PL, SK i UA (opis dla modelu po polsku, jak reszta instrukcji).
 */
export function projectBudgetTool(o: { companyId: string; withJournal: boolean; missing: string[] }) {
  return tool({
    description:
      'Budżet projektu (inwestycji, budowy) tej firmy: plan, wydano, zostało i prognoza na koniec – dla całego projektu albo jednej pozycji kosztorysu ' +
      '(np. „elektryka”, „stan surowy”), z ostrzeżeniami (przekroczenia, opóźnione etapy, brak gotówki). Użyj przy „ile zostało na …”, „czy mieszczę się w budżecie”, ' +
      '„ile wydaliśmy na …”, „prognoza kosztów projektu”. Odpowiedz krótko liczbami z wyniku i podaj link.',
    inputSchema: z.object({
      projekt: z
        .string()
        .max(120)
        .optional()
        .nullable()
        .describe('Nazwa projektu (fragment). Puste = jedyny aktywny projekt z budżetem.'),
      pozycja: z
        .string()
        .max(120)
        .optional()
        .nullable()
        .describe('Nazwa pozycji budżetu / kosztorysu (fragment). Puste = cały projekt.'),
    }),
    execute: async ({ projekt, pozycja }) => {
      try {
        return await budgetAnswer(o.companyId, [projekt, pozycja].filter(Boolean).join(' '), {
          projectHint: projekt ?? null,
          lineHint: pozycja ?? null,
          withJournal: o.withJournal,
        })
      } catch (e) {
        o.missing.push(`Budżet projektu: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się wczytać budżetu projektu'
      }
    },
  })
}
