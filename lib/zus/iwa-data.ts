import type { SupabaseClient } from '@supabase/supabase-js'
import { pitParams } from '@/lib/pit/params'
import { collectRcaPersons } from './employer-data'
import { collectSickness } from './sickness-data'
import { personKey } from './kedu'

/**
 * Liczba osób z ubezpieczeniem wypadkowym w każdym miesiącu roku – do ZUS IWA (blok III).
 * Z tych samych danych co RCA: pracownicy i zleceniobiorcy z list płac i rachunków (z podstawą wypadkowego),
 * osoby na zwolnieniu lekarskim lub opiekuńczym z Kadry → Nieobecności (nadal ubezpieczone) oraz właściciel JDG,
 * który płaci składki społeczne. Każda osoba liczona w miesiącu raz, nawet przy kilku umowach.
 */

/** kody RSA, przy których osoba dalej podlega ubezpieczeniu wypadkowemu (choroba, opieka, przerwa krótsza niż miesiąc) */
const STILL_INSURED = new Set(['331', '313', '314', '312', '151', '152'])

export interface IwaMonth {
  month: string
  count: number
  people: string[]
}

export async function collectIwaMonths(
  supabase: SupabaseClient,
  companyId: string,
  year: number,
  opts: { ownerInsured: boolean; ownerName?: string },
): Promise<IwaMonth[]> {
  const p = pitParams(year)
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  return Promise.all(
    months.map(async month => {
      const [staff, sick] = await Promise.all([
        collectRcaPersons(supabase, companyId, month, { accidentRatePct: 1.67, minWage: p.minWage }).catch(() => ({ persons: [], warnings: [] })),
        collectSickness(supabase, companyId, month).catch(() => ({ entries: [], sickPay: [], benefits: { sickness: 0, accident: 0 } })),
      ])
      const people = new Map<string, string>()
      const key = (x: { pesel: string; idType?: 'P' | '1' | '2'; lastName: string; firstName: string }) =>
        x.pesel ? personKey({ pesel: x.pesel, idType: x.idType, titleCode: '' }) : `${x.lastName}|${x.firstName}`.toLowerCase()
      for (const x of staff.persons) if (x.accidentBase > 0 || x.pl.wypadkowa > 0) people.set(key(x), `${x.firstName} ${x.lastName}`.trim())
      for (const e of sick.entries) if (STILL_INSURED.has(e.code)) people.set(key(e), `${e.firstName} ${e.lastName}`.trim())
      if (opts.ownerInsured) people.set('__owner__', opts.ownerName || 'właściciel')
      const list = [...people.values()].sort((a, b) => a.localeCompare(b, 'pl'))
      return { month, count: list.length, people: list }
    }),
  )
}
