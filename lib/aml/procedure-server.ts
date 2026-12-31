import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { userMembershipsStrict } from '@/lib/office/time-server'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInPoland } from '@/lib/insurance/status'
import { AML_OFFICE_ROLES, logAml, type AmlCtx } from './server'
import { AML_T } from './texts'
import { buildProcedure, type ProcedureChange, type ProcedureDoc, type UpcomingChange } from './procedure-core'

/** Procedura AML biura a brzmienie ustawy z kompendium: stan przepisów, przyjęte wersje, powiadomienia. */

export interface ProcedureLaw {
  key: string
  changes: ProcedureChange[]
  upcoming: UpcomingChange[]
  checkedAt: string | null
}

/** UA: немає бази законів у програмі – зміни закону перевіряє юрист бюро, тож змін тут не буває. */
export async function procedureLaw(): Promise<ProcedureLaw> {
  return { key: '', changes: [], upcoming: [], checkedAt: null }
}

export interface AdoptedProcedure {
  id: string
  version: number
  law_key: string
  adopted_at: string
}

export async function adoptedProcedures(officeKey: string): Promise<AdoptedProcedure[]> {
  const { data, error } = await createServiceRoleClient()
    .from('aml_procedures')
    .select('id, version, law_key, adopted_at')
    .eq('office_key', officeKey)
    .order('version', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as AdoptedProcedure[]
}

export async function adoptedContent(officeKey: string, id: string): Promise<ProcedureDoc | null> {
  const { data, error } = await createServiceRoleClient()
    .from('aml_procedures')
    .select('content')
    .eq('office_key', officeKey)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as { content: ProcedureDoc } | null)?.content ?? null
}

export async function procedureSettings(officeKey: string) {
  const { data, error } = await createServiceRoleClient()
    .from('aml_office_settings')
    .select('responsible_name, procedure_adopted_at')
    .eq('office_key', officeKey)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as { responsible_name: string | null; procedure_adopted_at: string | null } | null
}

/**
 * „Zatwierdź”: zapisuje treść jako przyjętą wersję biura. key = wersja, którą widział użytkownik (gdy ustawa zmieniła
 * się w międzyczasie, nie zatwierdzamy treści, której nie widział). null = przyjęto, inaczej komunikat.
 */
export async function adoptProcedure(ctx: AmlCtx, key: string | null): Promise<string | null> {
  const [law, versions, settings] = await Promise.all([
    procedureLaw(),
    adoptedProcedures(ctx.officeKey),
    procedureSettings(ctx.officeKey),
  ])
  if (key !== law.key) return AML_T.office.procStale
  if (versions[0]?.law_key === law.key) return null
  if (!settings?.responsible_name) return AML_T.office.procNeedPerson
  const today = todayInPoland()
  const db = createServiceRoleClient()
  const version = (versions[0]?.version ?? 0) + 1
  const { error } = await db.from('aml_procedures').insert({
    office_key: ctx.officeKey,
    version,
    law_key: law.key,
    content: buildProcedure(
      { office: ctx.officeName, responsible: settings.responsible_name, adopted: today },
      law.changes,
    ),
    adopted_by: ctx.user.id,
  })
  // 23505: ktoś z biura zatwierdził w tej samej chwili
  if (error && error.code !== '23505') throw new Error(error.message)
  const upd = await db
    .from('aml_office_settings')
    .update({
      procedure_adopted_at: today,
      procedure_reviewed_at: today,
      updated_at: new Date().toISOString(),
      updated_by: ctx.user.id,
    })
    .eq('office_key', ctx.officeKey)
  if (upd.error) throw new Error(upd.error.message)
  await logAml(ctx, null, 'procedure_adopted', { version, law_key: law.key })
  return null
}

interface Person {
  id: string
  email: string | null
}

/** Osoby, które prowadzą AML biura, i firma, w której pokazać dzwonek. */
async function officePeople(officeKey: string): Promise<{ companyId: string | null; people: Person[] }> {
  const db = createServiceRoleClient()
  if (officeKey.startsWith('user:')) {
    const id = officeKey.slice(5)
    const memberships = await userMembershipsStrict(id)
    const [user, firms] = await Promise.all([
      db.from('users').select('id, email').eq('id', id).maybeSingle(),
      db
        .from('companies')
        .select('id')
        .in(
          'id',
          memberships.map(m => m.company_id),
        )
        .eq('is_demo', false)
        .is('deleted_at', null)
        .limit(1),
    ])
    const error = user.error ?? firms.error
    if (error) throw new Error(error.message)
    const companyId = (firms.data?.[0] as { id: string } | undefined)?.id ?? null
    // Bez prawdziwej firmy (np. konto demo) – bez powiadomień
    return { companyId, people: companyId && user.data ? [user.data as Person] : [] }
  }
  const { data, error } = await db
    .from('company_users')
    .select('users:user_id (id, email), companies!inner(is_demo, deleted_at)')
    .eq('company_id', officeKey)
    .in('role', AML_OFFICE_ROLES)
    .eq('companies.is_demo', false)
    .is('companies.deleted_at', null)
  if (error) throw new Error(error.message)
  const people = new Map<string, Person>()
  for (const r of (data ?? []) as unknown as { users: Person | null }[]) if (r.users) people.set(r.users.id, r.users)
  return { companyId: officeKey, people: [...people.values()] }
}

const LINK = '/biuro/aml?tab=office'

/**
 * Po wczytaniu przepisów (cron kompendium, 2× na dobę): biura z przyjętą procedurą, której ustawa już się zmieniła,
 * dostają raz na zmianę dzwonek i e-mail z prośbą o zatwierdzenie nowej wersji.
 */
export async function notifyProcedureOffices(): Promise<{ changed: number; offices: number; emails: number }> {
  const law = await procedureLaw()
  const out = { changed: law.changes.length, offices: 0, emails: 0 }
  if (!law.changes.length) return out
  const db = createServiceRoleClient()
  const [settings, versions, notices] = await Promise.all([
    allRows(
      db.from('aml_office_settings').select('office_key').not('procedure_adopted_at', 'is', null),
      { key: 'office_key' }, // tabela bez kolumny id
    ),
    allRows(db.from('aml_procedures').select('office_key, version, law_key').order('id')),
    allRows(db.from('aml_procedure_notices').select('office_key').eq('law_key', law.key), {
      key: 'office_key',
    }),
  ])
  const error = settings.error ?? versions.error ?? notices.error
  if (error) throw new Error(error.message)
  const latest = new Map<string, { version: number; law_key: string }>()
  for (const v of (versions.data ?? []) as { office_key: string; version: number; law_key: string }[])
    if ((latest.get(v.office_key)?.version ?? 0) < v.version) latest.set(v.office_key, v)
  const done = new Set(((notices.data ?? []) as { office_key: string }[]).map(n => n.office_key))
  const offices = new Set([
    ...((settings.data ?? []) as { office_key: string }[]).map(s => s.office_key),
    ...latest.keys(),
  ])
  const units = law.changes.map(c => c.unit).join(', ')
  const title = 'Zmieniła się ustawa AML: zatwierdź nową wersję procedury'
  const body = `W ustawie o przeciwdziałaniu praniu pieniędzy zmieniły się przepisy, na których opiera się procedura AML biura: ${units}.\n\nMiSK przygotował nową wersję procedury. Sprawdź zmiany i kliknij „Zatwierdź nową wersję”: Panel biura → AML (pranie pieniędzy) → Procedura i szkolenia.`
  for (const office of offices) {
    if (done.has(office) || latest.get(office)?.law_key === law.key) continue
    const { companyId, people } = await officePeople(office)
    if (!people.length) continue
    // Najpierw ślad (klucz główny): równoległy przebieg nie wyśle drugi raz
    const { error: mark } = await db.from('aml_procedure_notices').insert({ office_key: office, law_key: law.key })
    if (mark) {
      if (mark.code === '23505') continue
      throw new Error(mark.message)
    }
    if (companyId) {
      const { error: bell } = await db.from('client_notifications').insert(
        people.map(p => ({
          company_id: companyId,
          user_id: p.id,
          assigned_to: p.id,
          title,
          body,
          type: 'system',
          status: 'unread',
          metadata: { kind: 'aml_procedure', link: LINK },
        })),
      )
      if (bell) console.error('[aml-procedura] dzwonek:', bell.message)
    }
    const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
    for (const p of emailConfigured() ? people : []) {
      if (!p.email) continue
      const r = await sendEmail({
        to: [p.email],
        subject: title,
        text: body,
        html: notificationEmailHtml(title, body, { label: 'Zobacz zmiany', url: `${base}${LINK}` }),
      })
      if ('error' in r) logMailError('[aml-procedura] e-mail:', r.error)
      else out.emails++
    }
    out.offices++
  }
  return out
}
