import { createServiceRoleClient } from '@/lib/supabase/server'
import { hasAbsenceIntent, parseAbsenceDates, rangeLabel } from '@/lib/absences/core'
import { createAbsence, TZ } from '@/lib/absences/store'
import { ABSENCE_WORDS, AT } from '@/lib/absences/texts'
import { todayIn } from '@/lib/cal-panel/core'
import type { WhatsAppAction } from '../router'

/**
 * Planowana nieobecność z WhatsAppa i z czatu MiSKI w aplikacji: „nie ma mnie od 21 grudnia do 04 stycznia”,
 * „nie będzie mnie 23.12”. Zawsze dotyczy osoby, która pisze (inną osobę dodaje się w panelu kalendarza
 * albo prosząc MiSKę w aplikacji). Zapis od razu – wpis można usunąć w panelu kalendarza. Plik identyczny w PL, SK i UA.
 */
export const absenceAction: WhatsAppAction = {
  key: 'absence',
  priority: 49,
  match: ctx => ctx.media.length === 0 && !!ctx.user && !!ctx.company && hasAbsenceIntent(ctx.text, ABSENCE_WORDS),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    const dates = parseAbsenceDates(ctx.text, todayIn(TZ), ABSENCE_WORDS)
    if (!dates) return { intent: 'absence', reply: AT.replyNoDates }
    const db = createServiceRoleClient()
    const name = ctx.user.name?.trim() || ctx.user.email
    const r = await createAbsence(db, {
      companyId: ctx.company.id,
      userId: ctx.user.id,
      personName: name,
      from: dates.from,
      to: dates.to,
      note: ctx.text.slice(0, 500),
      source: ctx.channel === 'app' ? 'miska' : 'whatsapp',
      createdBy: ctx.user.id,
    })
    const range = rangeLabel(dates.from, dates.to, true)
    return {
      intent: 'absence',
      reply: r.duplicate ? AT.replyDuplicate(name, range) : AT.replySaved(name, range, ctx.company.name),
    }
  },
}
