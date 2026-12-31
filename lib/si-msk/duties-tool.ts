import { tool } from 'ai'
import { z } from 'zod'
import { DUTIES, DUTIES_CHECKED_AT } from '@/lib/business-duties/content'
import { buildChecklist, type ChecklistRow } from '@/lib/business-duties/core'
import { DUTIES_PATH, loadDuties } from '@/lib/business-duties/server'
import { INDUSTRIES } from '@/lib/onboarding/rules'
import { todayLocal } from '@/lib/vehicle-history/core'

/**
 * MiSKa: „jakie mam obowiązki?”, „co z moim BHP?” – ta sama lista co ekran „BHP i obowiązki”.
 * Karta na pulpicie jest tylko przez pierwszy tydzień firmy, potem o obowiązkach opowiada MiSKa na pytanie.
 */
const LISTS: [ChecklistRow['bucket'], string][] = [
  ['todo', 'Do przygotowania'],
  ['watch', 'Na co uważać na co dzień'],
  ['have', 'Firma już ma'],
]

export async function dutiesAnswer(companyId: string, group: 'bhp' | 'firma' | null, today = todayLocal()) {
  const { profile, saved, marks } = await loadDuties(companyId)
  const rows = buildChecklist(DUTIES, profile, marks, today).filter(r => !group || r.duty.group === group)
  const line = ({ duty, bucket, mark, daysLeft }: ChecklistRow) =>
    [
      `- ${duty.title}`,
      bucket === 'have' ? '' : `: ${duty.text}`,
      mark?.valid_until ? ` (${daysLeft! < 0 ? 'ważność minęła' : 'ważne do'} ${mark.valid_until})` : '',
    ].join('')
  return [
    `Branża: ${INDUSTRIES[profile.industry]}, osób na etacie: ${profile.staff ? `od ${profile.staff}` : '0'}. Stan przepisów: ${DUTIES_CHECKED_AT}.`,
    ...(saved
      ? []
      : [
          'Profil firmy nie jest jeszcze zapisany, więc lista jest wstępna: poproś o sprawdzenie branży i liczby osób.',
        ]),
    ...LISTS.flatMap(([bucket, title]) => {
      const part = rows.filter(r => r.bucket === bucket)
      return part.length ? ['', `${title} (${part.length}):`, ...part.map(line)] : []
    }),
    '',
    `Zacznij od najważniejszych punktów „Do przygotowania”, resztę podaj w skrócie. Odhaczanie i daty: Firma → „BHP i obowiązki” (${DUTIES_PATH}).`,
  ].join('\n')
}

export function dutiesTool(companyId: string) {
  return tool({
    description:
      'BHP i inne obowiązki tej firmy dobrane do branży i liczby pracowników: czego brakuje, co firma już ma, na co uważać. ' +
      'Użyj przy pytaniach „jakie mam obowiązki”, „co z moim BHP”, „czego wymaga PIP / sanepid / straż”, „jakie pozwolenia muszę mieć”.',
    inputSchema: z.object({
      grupa: z
        .enum(['bhp', 'firma'])
        .nullable()
        .optional()
        .describe('bhp = tylko bezpieczeństwo pracy i pożarowe, firma = pozwolenia i rejestry; puste = wszystko'),
    }),
    execute: async ({ grupa }) => {
      try {
        return await dutiesAnswer(companyId, grupa ?? null)
      } catch {
        return `Nie udało się teraz odczytać listy obowiązków. Jest na ekranie Firma → „BHP i obowiązki” (${DUTIES_PATH}).`
      }
    },
  })
}
