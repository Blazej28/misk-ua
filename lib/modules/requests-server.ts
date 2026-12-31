import { companyMembers } from '@/lib/modules/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { effectiveModuleLevel, effectivePermissions, isOwnOnlyRole, isTeamAdminRole, moduleLevels } from '@/lib/team'
import { MODULE_PARENT, moduleLabel, type ModuleKey } from '@/lib/modules'
import { ownersOf } from '@/lib/join-request'
import { appUrl, trySendEmail } from '@/lib/team-server'
import { withCompany } from '@/lib/company-link'
import { sendPushToUser } from '@/lib/push/send'

/**
 * Prośby o włączenie modułu (tabela module_requests, migracja 531): osoba z firmy ogląda opis i samouczek wyłączonego
 * modułu, prosi szefa, a włącza go (i płaci) tylko Właściciel. Prośba sama niczego nie zmienia.
 */

export const REQUESTS_LINK = '/settings/program#prosby'
/** Tyle próśb jednej osoby może czekać naraz – żeby nie zasypać szefa powiadomieniami. */
export const MAX_PENDING = 5
export const NOTE_MAX = 500

export interface ModuleRequest {
  id: string
  user_id: string
  module_key: ModuleKey
  note: string | null
  status: 'pending' | 'approved' | 'declined' | 'cancelled'
  created_at: string
}

export interface PendingRequest extends ModuleRequest {
  name: string
  /** Po włączeniu modułu ta osoba i tak go nie zobaczy, dopóki nie dostanie dostępu w „Dostępach firmy” */
  needsAccess: boolean
}

const COLUMNS = 'id, user_id, module_key, note, status, created_at'

export async function myRequests(companyId: string, userId: string): Promise<ModuleRequest[]> {
  const { data } = await createServiceRoleClient()
    .from('module_requests')
    .select(COLUMNS)
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .in('status', ['pending', 'declined'])
    .order('created_at', { ascending: false })
    .limit(100)
  return (data ?? []) as ModuleRequest[]
}

/** Czekające prośby całej firmy – dla Właściciela i Administratora. */
export async function pendingRequests(companyId: string): Promise<PendingRequest[]> {
  const db = createServiceRoleClient()
  const { data } = await db
    .from('module_requests')
    .select(COLUMNS)
    .eq('company_id', companyId)
    .eq('status', 'pending')
    .order('created_at')
    .limit(200)
  const rows = (data ?? []) as ModuleRequest[]
  if (!rows.length) return []
  const byUser = new Map((await companyMembers(companyId)).map(m => [m.user_id, m]))
  // Osoba, która odeszła z firmy, nie zostawia próśb do rozpatrzenia
  return rows.flatMap(r => {
    const m = byUser.get(r.user_id)
    if (!m) return []
    const level = effectiveModuleLevel(
      m.role,
      effectivePermissions(m.role, m.permissions),
      moduleLevels(m.role, m.permissions),
      r.module_key,
    )
    return [
      {
        ...r,
        name: m.users?.name || m.users?.email || 'Osoba z firmy',
        needsAccess: isOwnOnlyRole(m.role) || level === 'none',
      },
    ]
  })
}

export type CreateResult = { ok: true } | { ok: false; status: number; error: string }

export async function createRequest(
  company: string,
  user: { id: string; name: string; email: string },
  key: ModuleKey,
  note: string | null,
): Promise<CreateResult> {
  const db = createServiceRoleClient()
  const { data: waiting, error: readError } = await db
    .from('module_requests')
    .select('module_key')
    .eq('company_id', company)
    .eq('user_id', user.id)
    .eq('status', 'pending')
  if (readError) return { ok: false, status: 500, error: 'Nie udało się wysłać prośby' }
  const keys = ((waiting ?? []) as { module_key: string }[]).map(r => r.module_key)
  if (keys.includes(key)) return { ok: false, status: 409, error: 'Ta prośba już czeka na decyzję szefa' }
  if (keys.length >= MAX_PENDING)
    return {
      ok: false,
      status: 429,
      error: `Masz już ${MAX_PENDING} prośb czekających na decyzję. Poczekaj na odpowiedź.`,
    }
  const { error } = await db
    .from('module_requests')
    .insert({ company_id: company, user_id: user.id, module_key: key, note })
  if (error)
    return error.code === '23505'
      ? { ok: false, status: 409, error: 'Ta prośba już czeka na decyzję szefa' }
      : { ok: false, status: 500, error: 'Nie udało się wysłać prośby' }
  // Prośba jest zapisana: błąd powiadomienia jej nie cofa, szef i tak zobaczy ją w Ustawieniach programu
  await notifyDeciders(company, user, key, note).catch(e =>
    console.error('[module-requests] powiadomienie:', (e as Error).message),
  )
  return { ok: true }
}

async function companyName(companyId: string): Promise<string> {
  const { data } = await createServiceRoleClient().from('companies').select('name').eq('id', companyId).maybeSingle()
  return (data as { name?: string } | null)?.name ?? 'Twoja firma'
}

const bell = (companyId: string, userId: string, title: string, body: string, link: string) =>
  createServiceRoleClient()
    .from('client_notifications')
    .insert({
      company_id: companyId,
      assigned_to: userId,
      title,
      body,
      type: 'system',
      status: 'unread',
      metadata: { kind: 'module_request', link },
    })

/** Dzwonek dla Właściciela i Administratora; e-mail i powiadomienie na telefon dla Właściciela, bo to on włącza. */
async function notifyDeciders(
  companyId: string,
  user: { id: string; name: string; email: string },
  key: ModuleKey,
  note: string | null,
) {
  const who = user.name || user.email
  const title = `${who} prosi o moduł „${moduleLabel(key)}”`
  const body =
    `${note ? `„${note}” ` : ''}Moduł jest teraz wyłączony. Włączyć go może właściciel firmy: ` +
    'Ustawienia → „Ustawienia programu” → „Prośby o moduły”.'
  const admins = [
    ...new Set(
      (await companyMembers(companyId))
        .filter(m => isTeamAdminRole(m.role) && m.user_id !== user.id)
        .map(m => m.user_id),
    ),
  ]
  await Promise.all(admins.map(id => bell(companyId, id, title, body, REQUESTS_LINK)))
  const owners = (await ownersOf(companyId)).filter(o => o.id !== user.id)
  const name = await companyName(companyId)
  await trySendEmail(
    [...new Set(owners.map(o => o.email).filter((e): e is string => !!e))],
    `${who} prosi o moduł „${moduleLabel(key)}” w firmie ${name}`,
    `${who} prosi o włączenie modułu „${moduleLabel(key)}” w firmie ${name}.` +
      (note ? `\n\nWiadomość: ${note}` : '') +
      '\n\nNic się nie zmieni, dopóki nie zdecydujesz. Cenę modułu zobaczysz przed włączeniem.',
    { label: 'Zobacz prośbę', url: withCompany(`${appUrl()}${REQUESTS_LINK}`, companyId) },
  )
  await Promise.all(
    owners.map(o =>
      sendPushToUser(o.id, { title, body: note ?? name, url: REQUESTS_LINK, companyId, tag: 'module-request' }).catch(
        () => 0,
      ),
    ),
  )
}

/** Odpowiedź dla osoby, która prosiła. Rola „Pracownik” nie ma dzwonka, więc zawsze także e-mail i telefon. */
async function notifyRequesters(companyId: string, rows: ModuleRequest[], approved: boolean) {
  if (!rows.length) return
  const db = createServiceRoleClient()
  const { data } = await db
    .from('users')
    .select('id, email')
    .in('id', [...new Set(rows.map(r => r.user_id))])
  const emails = new Map(((data ?? []) as { id: string; email: string | null }[]).map(u => [u.id, u.email]))
  const name = await companyName(companyId)
  for (const r of rows) {
    const label = moduleLabel(r.module_key)
    const title = approved ? `Moduł „${label}” jest włączony` : `Moduł „${label}” na razie nie będzie włączony`
    const body = approved
      ? `Szef włączył moduł, o który prosisz, w firmie ${name}. Gdy nie widzisz go w menu, poproś o dostęp w „Dostępach firmy”.`
      : `Właściciel firmy ${name} odpowiedział na Twoją prośbę: nie teraz.`
    const link = '/settings/program#popros'
    const email = emails.get(r.user_id)
    await Promise.all([
      bell(companyId, r.user_id, title, body, link),
      email
        ? trySendEmail([email], title, body, {
            label: 'Otwórz MiSK',
            url: withCompany(`${appUrl()}${link}`, companyId),
          })
        : null,
      sendPushToUser(r.user_id, { title, body, url: link, companyId, tag: 'module-request' }).catch(() => 0),
    ])
  }
}

/** Zamyka czekającą prośbę; warunek na status sprawia, że dwie osoby naraz nie rozpatrzą jej dwa razy. */
export async function closeRequest(
  companyId: string,
  id: string,
  status: 'declined' | 'cancelled',
  by: string,
  onlyUser?: string,
): Promise<boolean> {
  let q = createServiceRoleClient()
    .from('module_requests')
    .update({ status, decided_at: new Date().toISOString(), decided_by: by })
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('status', 'pending')
  if (onlyUser) q = q.eq('user_id', onlyUser)
  const { data, error } = await q.select(COLUMNS)
  if (error || !data?.length) return false
  if (status === 'declined')
    await notifyRequesters(companyId, data as ModuleRequest[], false).catch(e =>
      console.error('[module-requests] odpowiedź:', (e as Error).message),
    )
  return true
}

/** Moduły właśnie włączone (przełącznik, MiSKa, pakiet albo „Włącz”): czekające prośby o nie są spełnione. */
export async function settleRequests(companyId: string, keys: ModuleKey[], by: string | null): Promise<void> {
  if (!keys.length) return
  try {
    const { data } = await createServiceRoleClient()
      .from('module_requests')
      .update({ status: 'approved', decided_at: new Date().toISOString(), decided_by: by })
      .eq('company_id', companyId)
      .eq('status', 'pending')
      .in('module_key', keys)
      .select(COLUMNS)
    await notifyRequesters(companyId, (data ?? []) as ModuleRequest[], true)
  } catch (e) {
    // Moduł jest już włączony – błąd powiadomienia nie może tego zepsuć
    console.error('[module-requests] spełnione:', (e as Error).message)
  }
}

/** Moduł razem z nadrzędnym, bez którego i tak byłby wyłączony (np. Legalizacja → Kadry). */
export function withParent(key: ModuleKey): Partial<Record<ModuleKey, boolean>> {
  const parent = MODULE_PARENT[key]
  return { [key]: true, ...(parent ? { [parent]: true } : {}) }
}
