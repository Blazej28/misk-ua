import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { personModuleBlocked } from '@/lib/auth/company-access'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { diaryKindFromText, isBudgetQuestion, isDiaryText } from '@/lib/construction/core'
import { budgetAnswer, insertDiary, storeDiaryFiles } from '@/lib/construction/server'
import { CONSTR_TZ, BUDGET_CONTEXT, CONSTR_WA } from '@/lib/construction/texts'
import type { WaContext, WhatsAppAction } from '../router'

/**
 * Pakiet budowlany w WhatsAppie i czacie MiSKi:
 *  - project_diary: zdjęcie z podpisem „dziennik …”, „z budowy …”, „postęp prac …” (albo sam tekst „do dziennika …”)
 *    → wpis w dzienniku budowy projektu (nazwa projektu z podpisu; bez nazwy – jedyny projekt w toku),
 *  - project_budget: „ile zostało na elektrykę w budżecie Osiedle Lipowe?” → plan, wydano, zostało, prognoza.
 * Pracownicy na budowach (bez konta) mają osobną obsługę (lib/whatsapp/site-worker.ts).
 */
const FILE_TYPES = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: CONSTR_TZ })

async function blocked(ctx: WaContext, write: boolean): Promise<boolean> {
  if (!ctx.user || !ctx.company) return true
  if (write && !ctx.permissions.includes('invoices')) return true
  return !!(
    (await moduleDisabledMessage(ctx.company.id, 'projects')) ||
    (await personModuleBlocked(ctx.company.id, ctx.user.id, 'projects', write))
  )
}

export const projectDiaryAction: WhatsAppAction = {
  key: 'project_diary',
  priority: 42.5,
  match: ctx => {
    if (!ctx.user || !ctx.company || !isDiaryText(ctx.normalized)) return false
    // tylko zdjęcia / PDF albo sam tekst (inne pliki idą dalej jak zwykły dokument)
    return ctx.media.length === 0 || ctx.media.some(m => m.bytes && FILE_TYPES.test(m.contentType))
  },
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (await blocked(ctx, true)) return { intent: 'project_diary', reply: CONSTR_WA.diaryForbidden }
    const company = ctx.company
    const user = ctx.user
    const { data } = await createServiceRoleClient()
      .from('projects')
      .select('id, name, status')
      .eq('company_id', company.id)
      .order('created_at', { ascending: false })
      .limit(500)
    const projects = (data ?? []) as { id: string; name: string; status: string }[]
    if (!projects.length) return { intent: 'project_diary', reply: CONSTR_WA.diaryNoProjects }
    const open = projects.filter(p => p.status === 'active')
    const project = matchCompanyInText(ctx.text, projects) ?? (open.length === 1 ? open[0] : null)
    if (!project) return { intent: 'project_diary', reply: CONSTR_WA.diaryNoProject((open[0] ?? projects[0]).name) }
    const files = ctx.media.filter(m => m.bytes && FILE_TYPES.test(m.contentType)).slice(0, 12)
    const text = ctx.text.trim() || null
    if (!files.length && !text) return { intent: 'project_diary', reply: CONSTR_WA.diaryEmpty }
    const date = today()
    const save = async () => {
      const stored = await storeDiaryFiles(
        company.id,
        files.map(f => ({ bytes: f.bytes!, mime: f.contentType, name: f.originalName ?? f.fileName })),
        date,
      )
      await insertDiary({
        company_id: company.id,
        project_id: project.id,
        entry_date: date,
        kind: diaryKindFromText(ctx.normalized, stored.length > 0),
        text,
        files: stored,
        source: ctx.channel === 'app' ? 'app' : 'whatsapp',
        author_id: user.id,
        author_name: user.name || user.email || null,
        whatsapp_message_id: ctx.channel === 'app' ? null : ctx.messageId,
      })
      return stored.length
    }
    if (!files.length) {
      try {
        await save()
        return { intent: 'project_diary', reply: CONSTR_WA.diarySaved(project.name, 0) }
      } catch (e) {
        console.error('[whatsapp/project-diary]', (e as Error).message?.slice(0, 160))
        return { intent: 'project_diary', reply: CONSTR_WA.diaryError }
      }
    }
    // Zapis zdjęć trwa dłużej niż odpowiedź na webhook – w tle
    return {
      intent: 'project_diary',
      reply: CONSTR_WA.diarySaving(project.name, files.length),
      background: async () => {
        try {
          return CONSTR_WA.diarySaved(project.name, await save())
        } catch (e) {
          console.error('[whatsapp/project-diary]', (e as Error).message?.slice(0, 160))
          return CONSTR_WA.diaryError
        }
      },
    }
  },
}

export const projectBudgetAction: WhatsAppAction = {
  key: 'project_budget',
  whenSuspended: 'read',
  priority: 42.4,
  match: ctx =>
    !!ctx.user &&
    !!ctx.company &&
    ctx.media.length === 0 &&
    isBudgetQuestion(ctx.normalized) &&
    BUDGET_CONTEXT.test(ctx.normalized),
  handle: async ctx => {
    if (!ctx.company || (await blocked(ctx, false))) return null
    // Rachunki z dziennika pracowników tylko dla osób z dostępem do „Pracownicy na budowach”
    const withJournal = !(await personModuleBlocked(ctx.company.id, ctx.user!.id, 'site_workers', false))
    return { intent: 'project_budget', reply: await budgetAnswer(ctx.company.id, ctx.text, { withJournal }) }
  },
}
