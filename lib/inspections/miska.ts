import { createServiceRoleClient } from '@/lib/supabase/server'
import type { CompanyAccess } from '@/lib/auth/company-access'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { detectTemplate, isInspectionCommand, parsePeriod, periodLabel } from './core'
import { buildView, createInspection } from './store'
import { COMMAND_WORDS, IS, IT, PERIOD_WORDS, TEMPLATES } from './texts'
import { todayInCountry } from '@/lib/today'

/**
 * Polecenie w czacie MiSKI: „mam kontrolę ZUS, przygotuj dokumenty od 01.2025 do 06.2025”.
 * Zakłada kontrolę (albo otwiera tę samą, gdy już jest), zbiera dokumenty i otwiera ją na ekranie.
 * Zwraca null, gdy wiadomość nie jest takim poleceniem. Plik identyczny w PL, SK i UA.
 */
export async function inspectionCommand(input: {
  companyId: string
  access: CompanyAccess
  text: string
}): Promise<{ reply: string; intent: string; actions?: MiskaAssistantAction[] } | null> {
  const { text, access } = input
  if (!isInspectionCommand(text, COMMAND_WORDS)) return null
  const intent = 'polecenie: kontrola z urzędu'
  if (access.previewBy ?? access.user.previewBy) return null
  if (!access.isSuperAdmin && !access.permissions.includes('documents')) return { intent, reply: IS.miskaNoRight }
  const tpl = detectTemplate(text, TEMPLATES)
  if (!tpl) return { intent, reply: IS.miskaWhichKind(TEMPLATES.map(t => `${t.label} (${t.authority})`)) }
  const today = todayInCountry()
  const period = parsePeriod(text, today, PERIOD_WORDS)
  if (!period) return { intent, reply: IS.miskaNoPeriod(tpl.label) }
  const db = createServiceRoleClient()
  const r = await createInspection(db, {
    companyId: input.companyId,
    kind: tpl.key,
    from: period.from,
    to: period.to,
    source: 'miska',
    createdBy: access.user.id,
  })
  if (!r.row)
    return {
      intent,
      reply:
        r.error && /authority_inspections|42P01|aktualizację bazy/.test(r.error) ? IS.missingTable : IS.noticeFailed,
    }
  const href = `/client/kontrole/${r.row.id}`
  const actions: MiskaAssistantAction[] = [{ type: 'navigate', href, title: IT.title }]
  const label = periodLabel(period.from, period.to)
  if (r.duplicate) return { intent, reply: IS.miskaExisting(tpl.label, label), actions }
  const view = await buildView(db, r.row)
  const missing = view.items.filter(i => i.status === 'missing').map(i => i.label)
  return {
    intent,
    reply: IS.miskaCreated(tpl.label, label, view.summary.ok, view.summary.missing, missing),
    actions,
  }
}
