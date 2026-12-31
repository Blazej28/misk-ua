import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { isDemoRequest } from '@/lib/demo/guard'
import { noStore, requireMailUser } from '@/lib/mail/api'
import { cleanTemplateInput, type StoredTemplate } from '@/lib/mail/compose-core'
import { MT } from '@/lib/mail/texts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isTeamAdminRole } from '@/lib/team'

export const dynamic = 'force-dynamic'

const TABLE = 'mail_templates'
const MAX_PER_USER = 100
const db = () => createServiceRoleClient()

interface Row {
  id: string
  user_id: string
  company_id: string | null
  name: string
  subject: string
  body: string
}

/** Firma, do której osoba ma dostęp (null = brak dostępu albo brak firmy) i czy zarządza zespołem. */
async function companyOf(companyId: string | null | undefined, write = false) {
  // Id firmy trafia do filtra .or(): tylko litery, cyfry, „-” i „_” (audyt nocny 17.12, A-08 – bez wstrzyknięcia warunków PostgREST)
  if (!companyId || !/^[A-Za-z0-9_-]{1,64}$/.test(companyId)) return null
  const a = await requireCompanyAccess(companyId, { write })
  if (a.error) return null
  return { id: companyId, admin: a.access.isSuperAdmin || isTeamAdminRole(a.access.role) }
}

const out = (r: Row, userId: string, admin: boolean): StoredTemplate => ({
  id: r.id,
  name: r.name,
  subject: r.subject,
  text: r.body,
  shared: !!r.company_id,
  canDelete: r.user_id === userId || (!!r.company_id && admin),
})

/**
 * GET /api/poczta/szablony?companyId= – szablony w oknie „Nowa wiadomość”: prywatne osoby i firmowe wybranej firmy.
 * Brak tabeli (przed migracją 420) = pusta lista.
 */
export async function GET(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  const c = await companyOf(request.nextUrl.searchParams.get('companyId'))
  // własne prywatne + firmowe wybranej firmy (prywatnych szablonów innych osób nie widać)
  const base = db().from(TABLE).select('id, user_id, company_id, name, subject, body')
  const q = c
    ? base.or(`and(user_id.eq.${g.user.id},company_id.is.null),company_id.eq.${c.id}`)
    : base.eq('user_id', g.user.id).is('company_id', null)
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(200)
  if (error) return NextResponse.json({ templates: [] }, noStore)
  return NextResponse.json({ templates: ((data ?? []) as Row[]).map(r => out(r, g.user.id, !!c?.admin)) }, noStore)
}

/** POST { name?, subject, text, shared?, companyId? } – „Zapisz jako szablon” (shared = firmowy, widzi cała firma). */
export async function POST(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  if (await isDemoRequest()) return jsonError(403, MT.tplDemo)
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const t = cleanTemplateInput(b)
  if (!t) return jsonError(400, MT.tplEmpty)
  let companyId: string | null = null
  if (b.shared === true) {
    const c = await companyOf(typeof b.companyId === 'string' ? b.companyId : null, true)
    if (!c) return jsonError(403, MT.tplNoCompany)
    companyId = c.id
  }
  const { count } = await db().from(TABLE).select('id', { count: 'exact', head: true }).eq('user_id', g.user.id)
  if ((count ?? 0) >= MAX_PER_USER) return jsonError(400, MT.tplTooMany(MAX_PER_USER))
  // ta sama nazwa w tym samym miejscu = nadpisanie (np. poprawiony szablon)
  const same = db().from(TABLE).delete().eq('user_id', g.user.id).eq('name', t.name)
  await (companyId ? same.eq('company_id', companyId) : same.is('company_id', null))
  const { data, error } = await db()
    .from(TABLE)
    .insert({ user_id: g.user.id, company_id: companyId, name: t.name, subject: t.subject, body: t.text })
    .select('id, user_id, company_id, name, subject, body')
    .single()
  if (error || !data) return jsonError(500, MT.errGeneric)
  return NextResponse.json({ template: out(data as Row, g.user.id, false) }, noStore)
}

/** DELETE ?id= – usuwa własny szablon; firmowy także Właściciel / Administrator firmy. */
export async function DELETE(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(400, MT.errGeneric)
  const { data } = await db().from(TABLE).select('id, user_id, company_id').eq('id', id).maybeSingle()
  const row = data as Pick<Row, 'id' | 'user_id' | 'company_id'> | null
  if (!row) return NextResponse.json({ ok: true }, noStore)
  const own = row.user_id === g.user.id
  const admin = !own && row.company_id ? !!(await companyOf(row.company_id, true))?.admin : false
  if (!own && !admin) return jsonError(403, MT.tplNoDelete)
  await db().from(TABLE).delete().eq('id', id)
  return NextResponse.json({ ok: true }, noStore)
}
