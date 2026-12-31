import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { personModuleBlocked } from '@/lib/auth/company-access'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { formatAmount, parseProjectCost } from '@/lib/voice/voice-core'
import { VOICE_LOCALE as L } from '@/lib/voice/voice-locale'
import type { WhatsAppAction } from '../router'
import { todayInCountry } from '@/lib/today'

/**
 * „Dodaj koszt 450 zł do projektu Remont za farby” (tekstem albo głosem): wydatek w projekcie
 * (project_expenses – ta sama tabela co „Dodaj wydatek” na stronie projektu).
 * Głosówka z kwotą przechodzi wcześniej przez potwierdzenie (TAK), więc tu zapisujemy od razu.
 */
export const projectCostAction: WhatsAppAction = {
  key: 'project_cost',
  priority: 44,
  match: ctx => ctx.media.length === 0 && !!ctx.user && L.intents.projectCost.test(ctx.normalized),
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (
      !ctx.permissions.includes('invoices') ||
      (await moduleDisabledMessage(ctx.company.id, 'projects')) ||
      (await personModuleBlocked(ctx.company.id, ctx.user.id, 'projects'))
    ) {
      return { intent: 'project_cost', reply: L.texts.projectCostForbidden }
    }
    const supabase = createServiceRoleClient()
    const { data } = await supabase
      .from('projects')
      .select('id, name, status')
      .eq('company_id', ctx.company.id)
      .order('created_at', { ascending: false })
      .limit(500)
    const projects = (data ?? []) as { id: string; name: string; status: string }[]
    if (!projects.length) return { intent: 'project_cost', reply: L.texts.projectCostNoProjects }
    // nazwa projektu z polecenia; bez nazwy – jedyny projekt w toku
    const open = projects.filter(p => p.status !== 'settled')
    const project = matchCompanyInText(ctx.text, projects) ?? (open.length === 1 ? open[0] : null)
    if (!project) {
      return {
        intent: 'project_cost',
        reply: L.texts.projectCostNoProject(
          open
            .slice(0, 5)
            .map(p => `„${p.name}”`)
            .join(', ') || projects[0].name,
        ),
      }
    }
    const { amount, title } = parseProjectCost(ctx.text, ctx.normalized, L)
    if (amount === null) return { intent: 'project_cost', reply: L.texts.projectCostMissingAmount }
    const { error } = await supabase.from('project_expenses').insert({
      project_id: project.id,
      company_id: ctx.company.id,
      created_by: ctx.user.id,
      title,
      amount,
      expense_date: todayInCountry(),
      notes: ctx.channel === 'app' ? 'MiSKA в застосунку' : ctx.voice ? 'WhatsApp (голосове повідомлення)' : 'WhatsApp',
    })
    if (error) {
      console.error('[whatsapp/project-cost]', error.code, error.message?.slice(0, 160))
      return { intent: 'project_cost', reply: L.texts.projectCostError }
    }
    return { intent: 'project_cost', reply: L.texts.projectCostAdded(formatAmount(amount, L), project.name, title) }
  },
}
