import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds } from '@/lib/auth/company-access'
import { isProtocolWriter } from '@/lib/invoicing/site-protocols-server'
import type { SessionUser } from '@/lib/session'
import { linkedDemoEmail } from '@/lib/demo/linked-email'
import type { DemoKind } from '@/lib/demo/kinds'

/**
 * Demo dla osoby już zalogowanej (np. protokolant, księgowa, właściciel).
 *
 * Nie dokładamy firm demo do prawdziwego konta: osoba dostaje osobne konto demo „przypięte”
 * do swojego konta (demo_leads.source_user_id). Konto demo NIE dostaje jej e-maila ani telefonu,
 * bo blokada wysyłek demo (lib/demo/guard.ts) blokuje adresy kont demo – prawdziwe konto
 * przestałoby dostawać wiadomości. Prawdziwa sesja czeka w ciasteczku DEMO_RETURN_COOKIE
 * i wraca przyciskiem „Wróć do swojego konta”.
 */

export { linkedDemoEmail }
export { DEMO_RETURN_COOKIE } from '@/lib/auth/session-token'

/** Etykiety ról w historii leadów (panel superadmina). */
export const LINKED_TEXTS = {
  roles: {
    super_admin: 'Superadmin',
    protocol_writer: 'Protokolant',
    accountant: 'Księgowa',
    owner: 'Właściciel / pracownik firmy',
    user: 'Użytkownik programu',
  },
  noteFallback: (role: string) => `Zalogowany użytkownik programu (${role}) – wszedł w demo bez formularza.`,
}

/** Jak opisać osobę w historii: protokolant, księgowa, właściciel… */
export async function describeRole(user: SessionUser): Promise<string> {
  if (user.role === 'super_admin') return LINKED_TEXTS.roles.super_admin
  if (await isProtocolWriter(user.id, user.email).catch(() => false)) return LINKED_TEXTS.roles.protocol_writer
  if ((await accountantCompanyIds(user.id).catch(() => [] as string[])).length) return LINKED_TEXTS.roles.accountant
  const { data } = await createServiceRoleClient().from('company_users').select('id').eq('user_id', user.id).limit(1)
  return data && data.length ? LINKED_TEXTS.roles.owner : LINKED_TEXTS.roles.user
}

/** Nazwa pierwszej firmy osoby (do leada, żeby było wiadomo, skąd jest). */
async function firstCompanyName(userId: string): Promise<string | null> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('companies!inner(name, is_demo, deleted_at)')
    .eq('user_id', userId)
    .eq('companies.is_demo', false)
    .is('companies.deleted_at', null)
    .limit(1)
  const c = (data?.[0] as unknown as { companies?: { name?: string } } | undefined)?.companies
  return c?.name ?? null
}

const missingColumn = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204' || /column/i.test(e.message ?? ''))

/**
 * Konto demo przypięte do prawdziwego konta: istniejące albo nowe.
 * Zwraca id konta demo i id leada (historia oglądania demo).
 */
export async function ensureLinkedDemoUser(
  real: SessionUser,
  kind: DemoKind,
  meta: { ipHash: string | null; userAgent: string; skipLead?: boolean },
): Promise<{ demoUserId: string; leadId: string | null; created: boolean; role: string }> {
  const supabase = createServiceRoleClient()
  const email = linkedDemoEmail(real.id)
  const role = await describeRole(real)
  const now = new Date().toISOString()

  const { data: existing } = await supabase.from('users').select('id, is_demo').eq('email', email).maybeSingle()
  let demoUserId = (existing as { id: string; is_demo: boolean } | null)?.is_demo
    ? (existing as { id: string }).id
    : null
  let created = false
  if (!demoUserId) {
    demoUserId = `user-demo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
    const { error } = await supabase.from('users').insert({
      id: demoUserId,
      email,
      name: real.name || real.email,
      phone: null,
      role: 'company_owner',
      // Hasła nikt nie zna: do tego demo wchodzi się tylko z prawdziwego konta
      password_hash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12),
      is_demo: true,
      created_at: now,
      updated_at: now,
      last_login_at: now,
    })
    if (error) throw new Error('users: ' + error.message)
    created = true
  }

  // Testowe panele superadmina: to nie jest zainteresowana osoba, więc bez leada i historii wejść
  if (meta.skipLead) return { demoUserId, leadId: null, created, role }

  // Lead: jeden na konto demo; każde wejście dopisujemy do historii (views)
  const { data: leadRow } = await supabase
    .from('demo_leads')
    .select('*')
    .eq('user_id', demoUserId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const lead = leadRow as { id: string; visits?: number; views?: unknown } | null
  const view = { at: now, kind }
  if (lead) {
    const prev = Array.isArray(lead.views) ? lead.views : []
    const patch: Record<string, unknown> = {
      last_seen_at: now,
      visits: (lead.visits ?? 1) + 1,
      demo_kind: kind,
      source_user_id: real.id,
      source_role: role,
      views: [...prev, view].slice(-100),
    }
    let { error } = await supabase.from('demo_leads').update(patch).eq('id', lead.id)
    if (missingColumn(error))
      ({ error } = await supabase
        .from('demo_leads')
        .update({ last_seen_at: now, visits: (lead.visits ?? 1) + 1, demo_kind: kind })
        .eq('id', lead.id))
    if (error) console.error('[demo/linked] lead update', error.message)
    return { demoUserId, leadId: lead.id, created, role }
  }

  const base = {
    user_id: demoUserId,
    name: real.name || real.email,
    email: real.email,
    phone: real.phone ?? null,
    company_name: await firstCompanyName(real.id).catch(() => null),
    demo_kind: kind,
    // Osoba już korzysta z programu: zgody marketingowej tu nie zbieramy
    consent_contact: false,
    ip_hash: meta.ipHash,
    user_agent: meta.userAgent.slice(0, 300),
  }
  let ins = await supabase
    .from('demo_leads')
    .insert({ ...base, source_user_id: real.id, source_role: role, views: [view] })
    .select('id')
    .single()
  // Baza bez migracji 236: zapis bez nowych kolumn, rola w notatce
  if (missingColumn(ins.error))
    ins = await supabase
      .from('demo_leads')
      .insert({ ...base, note: LINKED_TEXTS.noteFallback(role) })
      .select('id')
      .single()
  if (ins.error) console.error('[demo/linked] lead insert', ins.error.message)
  return { demoUserId, leadId: (ins.data as { id: string } | null)?.id ?? null, created, role }
}

/** Dopisuje wejście do historii leada (np. „Inne demo” w trakcie sesji demo). */
export async function recordDemoView(demoUserId: string, kind: DemoKind) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('demo_leads')
    .select('*')
    .eq('user_id', demoUserId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const lead = data as { id: string; views?: unknown } | null
  if (!lead || !('views' in lead)) return
  const prev = Array.isArray(lead.views) ? lead.views : []
  const { error } = await supabase
    .from('demo_leads')
    .update({
      views: [...prev, { at: new Date().toISOString(), kind }].slice(-100),
      last_seen_at: new Date().toISOString(),
    })
    .eq('id', lead.id)
  if (error) console.error('[demo/linked] view', error.message)
}
