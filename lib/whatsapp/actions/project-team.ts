import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { canAccessCompany } from '@/lib/auth/company-access'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { resolveProjectRole } from '@/lib/site-workers/roles-server'
import {
  formatTeam,
  matchPerson,
  matchProjectName,
  parseOwnerCommand,
  TEAM_WA,
  type OwnerCommand,
} from '@/lib/site-workers/team-core'
import {
  moveWorker,
  openAssignments,
  setAssignmentRole,
  WORKER_COLUMNS,
  type ProjectRole,
  type SiteWorker,
} from '@/lib/site-workers/service'
import type { WaContext, WaResult, WhatsAppAction } from '../router'

/**
 * Właściciel (albo osoba z pełnym dostępem) prowadzi projekty i ludzi z WhatsAppa / czatu MiSKi:
 *   „nowy projekt …” → projekt w Sprzedaż → Projekty (te same uprawnienia co „Nowy projekt” w aplikacji:
 *     faktury + pełny dostęp do modułu Projekty),
 *   „przypisz … do … jako …”, „zmień rolę … na …”, „zdejmij … z budowy”, „kto jest na …”
 *     → moduł „Pracownicy na budowach” (te same uprawnienia co ekran i /api/site-workers: pełny dostęp do modułu).
 * Uprawnienia liczy serwer z company_users (canAccessCompany) – nie z tego, co napisano w wiadomości.
 * Rola na projekcie to opis – nie zmienia dostępów w aplikacji (te są w Dostępach firmy).
 */

type Ctx = WaContext & { user: NonNullable<WaContext['user']>; company: NonNullable<WaContext['company']> }

const reply = (r: string): WaResult => ({ intent: 'project_team', reply: r })

async function activeProjects(companyId: string) {
  const { data } = await createServiceRoleClient()
    .from('projects')
    .select('id, name, status')
    .eq('company_id', companyId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(500)
  return (data ?? []) as { id: string; name: string; status: string }[]
}

async function activeWorkers(companyId: string): Promise<SiteWorker[]> {
  const { data } = await createServiceRoleClient()
    .from('site_workers')
    .select(WORKER_COLUMNS)
    .eq('company_id', companyId)
    .eq('active', true)
    .order('name')
    .limit(1000)
  return (data ?? []) as SiteWorker[]
}

async function resolveRole(companyId: string, text: string | null): Promise<ProjectRole | undefined> {
  if (!text) return undefined
  return (await resolveProjectRole(companyId, text)) ?? undefined
}

async function createProject(ctx: Ctx, cmd: Extract<OwnerCommand, { type: 'create_project' }>): Promise<WaResult> {
  const cid = ctx.company.id
  const ok = await canAccessCompany({ id: ctx.user.id }, cid, {
    permission: 'invoices',
    module: 'projects',
    write: true,
  })
  if (!ok) return reply(TEAM_WA.forbiddenProjects)
  const supabase = createServiceRoleClient()
  const { data: existing } = await supabase.from('projects').select('id, name').eq('company_id', cid).limit(1000)
  const same = matchProjectName(cmd.name, (existing ?? []) as { id: string; name: string }[])
  if (same.one && same.one.name.trim().toLowerCase() === cmd.name.trim().toLowerCase())
    return reply(TEAM_WA.exists(same.one.name))
  const { error } = await supabase.from('projects').insert({
    company_id: cid,
    name: cmd.name,
    kind: cmd.kind,
    status: 'active',
    created_by: ctx.user.id,
    notes: ctx.channel === 'app' ? 'Створено в чаті MiSKa' : 'Створено через WhatsApp',
  })
  if (error) {
    console.error('[whatsapp/project-team] projekt:', error.code, error.message?.slice(0, 160))
    return reply(TEAM_WA.error)
  }
  return reply(TEAM_WA.created(cmd.name, cmd.kind))
}

/** Pracownik firmy po imieniu: kartoteka „Pracownicy na budowach”, potem osoby z kontem w firmie (numer z konta). */
async function findOrCreateWorker(
  ctx: Ctx,
  person: string,
  phoneText: string | null,
): Promise<{ worker: SiteWorker; isNew: boolean } | { reply: string }> {
  const cid = ctx.company.id
  const supabase = createServiceRoleClient()
  const workers = await activeWorkers(cid)
  const create = async (name: string, phone: string) => {
    const same = workers.find(w => phoneVariants(phone).includes(w.phone))
    if (same) return { worker: same, isNew: false }
    const { data, error } = await supabase
      .from('site_workers')
      .insert({ company_id: cid, name: name.slice(0, 120), phone, kind: 'employee', created_by: ctx.user.id })
      .select(WORKER_COLUMNS)
      .single()
    if (error || !data) {
      console.error('[whatsapp/project-team] pracownik:', error?.code, error?.message?.slice(0, 160))
      return { reply: TEAM_WA.error }
    }
    return { worker: data as SiteWorker, isNew: true }
  }

  if (phoneText) {
    const phone = normalizePhone(phoneText)
    if (!phone) return { reply: TEAM_WA.badPhone }
    return create(person, phone)
  }
  const m = matchPerson(person, workers)
  if (m.one) return { worker: m.one, isNew: false }
  if (m.many.length) return { reply: TEAM_WA.personAmbiguous(m.many.map(w => w.name)) }

  // Osoba z kontem w tej firmie (np. Pracownik): numer z konta – po nim MiSKa rozpozna jej zdjęcia
  const { data: members } = await supabase
    .from('company_users')
    .select('user_id, users!company_users_user_id_fkey!inner(name, phone)')
    .eq('company_id', cid)
    .limit(500)
  const people = (
    (members ?? []) as unknown as { user_id: string; users: { name: string | null; phone: string | null } }[]
  )
    .filter(x => x.users?.name)
    .map(x => ({ name: x.users.name as string, phone: x.users.phone }))
  const u = matchPerson(person, people)
  if (u.many.length) return { reply: TEAM_WA.personAmbiguous(u.many.map(p => p.name)) }
  if (!u.one) return { reply: TEAM_WA.personNotFound(person) }
  const phone = normalizePhone(u.one.phone)
  if (!phone) return { reply: TEAM_WA.personNoPhone(u.one.name) }
  return create(u.one.name, phone)
}

async function findWorker(ctx: Ctx, person: string): Promise<SiteWorker | { reply: string }> {
  const m = matchPerson(person, await activeWorkers(ctx.company.id))
  if (m.one) return m.one
  if (m.many.length) return { reply: TEAM_WA.personAmbiguous(m.many.map(w => w.name)) }
  return { reply: TEAM_WA.personNotFound(person) }
}

async function teamCommand(ctx: Ctx, cmd: Exclude<OwnerCommand, { type: 'create_project' }>): Promise<WaResult | null> {
  const cid = ctx.company.id
  const read = cmd.type === 'team'
  if (await moduleDisabledMessage(cid, 'site_workers')) return read && !cmd.project ? null : reply(TEAM_WA.moduleOff)
  const ok = await canAccessCompany({ id: ctx.user.id }, cid, {
    view: 'site_workers',
    module: 'site_workers',
    write: !read,
  })
  if (!ok) return read && !cmd.project ? null : reply(TEAM_WA.forbiddenTeam)

  if (cmd.type === 'team') {
    const projects = await activeProjects(cid)
    let shown = projects
    if (cmd.project) {
      const p = matchProjectName(cmd.project, projects)
      if (!p.one)
        return reply(
          p.many.length
            ? TEAM_WA.projectAmbiguous(p.many.map(x => x.name))
            : TEAM_WA.projectNotFound(
                cmd.project,
                projects.map(x => x.name),
              ),
        )
      shown = [p.one]
    }
    const workers = await activeWorkers(cid)
    const assigns = await openAssignments(workers.map(w => w.id))
    const name = new Map(workers.map(w => [w.id, w.name]))
    const rows = shown.slice(0, 15).map(p => ({
      project: p.name,
      people: assigns
        .filter(a => a.project_id === p.id)
        .map(a => ({ name: name.get(a.worker_id) ?? '—', role: a.role_name })),
    }))
    const unassigned = cmd.project ? [] : workers.filter(w => !assigns.some(a => a.worker_id === w.id)).map(w => w.name)
    return reply(formatTeam(rows, unassigned.slice(0, 20)))
  }

  if (cmd.type === 'assign') {
    const projects = await activeProjects(cid)
    const p = matchProjectName(cmd.project, projects)
    if (!p.one) {
      // „dodaj X do Y” bez numeru i bez pasującego projektu to pewnie inne polecenie – oddajemy dalej
      if (cmd.verb === 'dodaj' && !cmd.phone && !p.many.length) return null
      return reply(
        p.many.length
          ? TEAM_WA.projectAmbiguous(p.many.map(x => x.name))
          : TEAM_WA.projectNotFound(
              cmd.project,
              projects.map(x => x.name),
            ),
      )
    }
    const found = await findOrCreateWorker(ctx, cmd.person, cmd.phone)
    if ('reply' in found) return reply(found.reply)
    const role = await resolveRole(cid, cmd.role)
    const before = (await openAssignments([found.worker.id])).find(a => a.project_id !== p.one!.id)
    await moveWorker(cid, [found.worker.id], p.one.id, ctx.user.id, role)
    return reply(
      TEAM_WA.assigned(found.worker.name, p.one.name, role?.name ?? null, found.isNew, before?.project_name ?? null),
    )
  }

  const w = await findWorker(ctx, cmd.person)
  if ('reply' in w) return reply(w.reply)
  const open = (await openAssignments([w.id]))[0]
  const projectName = open
    ? ((await activeProjects(cid)).find(p => p.id === open.project_id)?.name ?? open.project_name)
    : null
  const current = open ? { ...open, project_name: projectName! } : null
  if (cmd.type === 'unassign') {
    if (!current) return reply(TEAM_WA.notAssigned(w.name))
    await moveWorker(cid, [w.id], null, ctx.user.id)
    return reply(TEAM_WA.unassigned(w.name, current.project_name))
  }
  // set_role
  if (!current) return reply(TEAM_WA.roleNoProject(w.name))
  const role = (await resolveRole(cid, cmd.role))!
  await setAssignmentRole(cid, w.id, role)
  return reply(TEAM_WA.roleSet(w.name, role.name, current.project_name))
}

export const projectTeamAction: WhatsAppAction = {
  key: 'project_team',
  whenSuspended: 'self',
  // przed „dodaj koszt … do projektu” (44) i dziennikiem budowy; polecenia z kosztem/plikiem parser odrzuca
  priority: 44.6,
  match: ctx => !!ctx.user && ctx.media.length === 0 && parseOwnerCommand(ctx.text) !== null,
  handle: async ctx => {
    const cmd = parseOwnerCommand(ctx.text)
    if (!cmd || !ctx.user) return null
    if (!ctx.company) return cmd.type === 'team' ? null : reply(TEAM_WA.noCompany)
    const c = ctx as Ctx
    try {
      if (cmd.type === 'create_project') return await createProject(c, cmd)
      return await teamCommand(c, cmd)
    } catch (e) {
      console.error('[whatsapp/project-team]', (e as Error).message?.slice(0, 160))
      return reply(TEAM_WA.error)
    }
  },
}
