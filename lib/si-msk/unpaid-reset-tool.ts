import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_LOCALE } from '@/lib/country'
import { todayInPoland } from '@/lib/insurance/status'
import { isDay, resetPlan, resetUnpaid } from '@/lib/invoicing/unpaid-reset'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { prepareAndRun, withTarget, type TargetedWrite } from '@/lib/si-msk/pending-target'

const zl = (n: number) => `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

/**
 * „Wyzeruj mi zaległe płatności, zaczynam od nowa”: to samo co Zakupy → „Niezapłacone” → „Zacznij od nowa…”.
 * Lista faktur powstaje przed pytaniem (SEC-11): po „Zapisz” zmienią się tylko te, o które osoba została zapytana.
 */
export function unpaidResetTool(o: { supabase: SupabaseClient; companyId: string }) {
  type Args = { przed_dniem?: string | null; takze_przed_terminem?: boolean | null }
  const write: TargetedWrite<Args> = {
    prepare: async ({ przed_dniem, takze_przed_terminem }) => {
      const before = przed_dniem || todayInPoland()
      if (!isDay(before)) return { result: { ok: false, blad: 'Podaj dzień w formacie RRRR-MM-DD.' } }
      const keep = !takze_przed_terminem
      const plan = await resetPlan(o.supabase, o.companyId, before)
      const ids = keep ? plan.ids : [...plan.ids, ...plan.upcomingIds]
      if (!ids.length)
        return { result: { ok: false, blad: `Nie ma takich niezapłaconych faktur zakupowych sprzed ${before}.` } }
      const total = plan.total + (keep ? 0 : plan.upcomingTotal)
      return {
        question: AT.pw.unpaidReset(ids.length, zl(total), before, keep ? plan.upcomingCount : 0),
        target: { ids, before, keep },
      }
    },
    runTarget: async (_a, target) => {
      const ids = Array.isArray(target.ids) ? target.ids.map(String) : []
      if (!isDay(target.before) || !ids.length) return { ok: false, blad: 'To potwierdzenie jest nieaktualne.' }
      const r = await resetUnpaid(o.supabase, o.companyId, target.before, target.keep !== false, new Set(ids))
      if (!r.done) return { ok: false, blad: 'Te faktury są już zapłacone.' }
      return { ok: true, zapisano: AT.unpaidResetDone(r.done, zl(r.total), r.failed) }
    },
  }
  const base = tool({
    description:
      'Zaległe płatności „od nowa”: oznacza naraz jako zapłacone wszystkie niezapłacone faktury ZAKUPOWE (kosztowe) wystawione przed podanym dniem. ' +
      'Użyj, gdy osoba prosi: „wyzeruj mi zaległe płatności”, „wyzeruj braki płatności do dziś”, „zaczynam od nowa z płatnościami”. ' +
      'Faktur nie usuwa, zmianę można cofnąć. Osoba potwierdza na karcie z liczbą faktur i kwotą. Nie dotyczy faktur sprzedaży.',
    inputSchema: z.object({
      przed_dniem: z.string().max(10).optional().nullable().describe('dzień RRRR-MM-DD; puste = dzisiaj'),
      takze_przed_terminem: z
        .boolean()
        .optional()
        .nullable()
        .describe('true tylko, gdy osoba chce objąć także faktury, których termin płatności jeszcze nie minął'),
    }),
    execute: async (args): Promise<unknown> => prepareAndRun(write, args),
  })
  return withTarget(base, write)
}
