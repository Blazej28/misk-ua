import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDaysIso, cleanAbsenceInput, rangeLabel } from '@/lib/absences/core'
import { companyPeople, createAbsence, listAbsences, TZ, userName } from '@/lib/absences/store'
import { normalizeText } from '@/lib/whatsapp/router'
import { todayIn } from '@/lib/cal-panel/core'

/**
 * MiSKa-asystentka: planowane nieobecności firmy (panel kalendarza → „Planowane nieobecności”).
 * Odczyt dla każdego z dostępem do firmy; dodanie zapisuje się po kliknięciu „Zapisz” na karcie w czacie (F-15).
 * Plik identyczny w PL, SK i UA.
 */
const dateOk = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export function assistantAbsenceTools(o: { supabase: SupabaseClient; companyId: string; userId: string }) {
  return {
    planowane_nieobecnosci: tool({
      description:
        'Planowane nieobecności w firmie (kto i kiedy go nie będzie – informacja zespołu, nie urlopy z Kadr). ' +
        'Użyj przy „kogo nie ma w tym tygodniu”, „kiedy nie będzie Agnieszki”, „czy ktoś ma wolne w święta”.',
      inputSchema: z.object({
        od: dateOk.optional().nullable().describe('Pierwszy dzień, RRRR-MM-DD. Puste = dziś.'),
        do: dateOk.optional().nullable().describe('Ostatni dzień, RRRR-MM-DD. Puste = 60 dni od początku.'),
      }),
      execute: async ({ od, do: to }) => {
        const from = od ?? todayIn(TZ)
        const until = to && to >= from ? to : addDaysIso(from, 60)
        const list = await listAbsences(o.supabase, o.companyId, from, until)
        if (!list.length) return `Brak planowanych nieobecności od ${from} do ${until}.`
        return [
          `Planowane nieobecności ${from} – ${until}:`,
          ...list.map(a => `- ${a.personName}: ${rangeLabel(a.from, a.to, true)}${a.note ? ` (${a.note})` : ''}`),
        ].join('\n')
      },
    }),
    dodaj_nieobecnosc: tool({
      description:
        'Zapisuje planowaną nieobecność osoby (np. „nie ma mnie od 21 grudnia do 4 stycznia”, „Marka nie będzie w piątek”). ' +
        'Zespół widzi ją w panelu kalendarza i na starcie, MiSKa przypomina dzień wcześniej. Nie dotyczy urlopów w Kadrach. ' +
        'Zapis po potwierdzeniu osoby na karcie w czacie; potem można usunąć w panelu kalendarza.',
      inputSchema: z.object({
        kto: z
          .string()
          .max(120)
          .optional()
          .nullable()
          .describe('Imię (i nazwisko) nieobecnej osoby. Puste = osoba, która pisze („mnie”, „nie będzie mnie”).'),
        od: dateOk.describe('Pierwszy dzień nieobecności, RRRR-MM-DD (licz od dzisiejszej daty)'),
        do: dateOk.optional().nullable().describe('Ostatni dzień (włącznie), RRRR-MM-DD. Puste = jeden dzień.'),
        notatka: z.string().max(500).optional().nullable().describe('Np. powód, zastępstwo'),
      }),
      execute: async ({ kto, od, do: to, notatka }) => {
        let userId: string | null = null
        let personName = (kto ?? '').trim()
        if (!personName) {
          userId = o.userId
          personName = await userName(o.supabase, o.userId)
        } else {
          // osoba z dostępem do firmy o pasującym imieniu – wpis przypięty do jej konta
          const want = normalizeText(personName)
          const people = await companyPeople(o.supabase, o.companyId)
          const hit = people.filter(p => {
            const n = normalizeText(p.name)
            return n === want || n.split(' ').some(part => part.length > 2 && want.split(' ').includes(part))
          })
          if (hit.length === 1) {
            userId = hit[0].id
            personName = hit[0].name
          }
        }
        const c = cleanAbsenceInput({ personName, from: od, to: to ?? od, note: notatka })
        if (!c.ok) return { ok: false, blad: c.error === 'order' ? 'Data końca jest przed początkiem.' : 'Złe daty.' }
        const r = await createAbsence(o.supabase, {
          companyId: o.companyId,
          userId,
          personName: c.personName,
          from: c.from,
          to: c.to,
          note: c.note,
          source: 'miska',
          createdBy: o.userId,
        })
        return {
          ok: true,
          zapisano: `${c.personName}, ${rangeLabel(c.from, c.to, true)}`,
          ...(r.duplicate ? { uwaga: 'Ten wpis już był zapisany wcześniej.' } : {}),
          przypomnienie: r.reminded ? 'dzień wcześniej o 8:00' : 'brak (nieobecność zaczyna się dziś albo jutro rano)',
        }
      },
    }),
  }
}
