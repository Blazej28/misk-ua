/**
 * Uprawnienia nadane w KSeF w kontekście NIP firmy (kto: osoba / podmiot, co może) zestawione z dostępami w MiSK.
 * Odczyt wymaga w KSeF „Przeglądania uprawnień” (CredentialsRead) albo „Zarządzania uprawnieniami”,
 * odebranie – „Zarządzania uprawnieniami” (CredentialsManage). Tylko serwer.
 */
import { readChecked } from '@/lib/supabase/checked'
import { ksefApiBase, ksefEnvironment } from '@/lib/ksef/environment'
import { ksefHttp } from '@/lib/ksef/http'
import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient, fromStored } from '@/lib/ksef/ksef-client'
import { openSecret, type StoredCredential } from '@/lib/ksef/credentials'
import { effectivePermissions, roleLabel } from '@/lib/team'

const KSEF_BASE = ksefApiBase()

export const SCOPE_PL: Record<string, string> = {
  InvoiceRead: 'przeglądanie faktur',
  InvoiceWrite: 'wystawianie faktur',
  CredentialsManage: 'zarządzanie uprawnieniami',
  CredentialsRead: 'przeglądanie uprawnień',
  Introspection: 'historia sesji (UPO)',
  SubunitManage: 'jednostki podrzędne',
  EnforcementOperations: 'egzekucja',
  CollectiveIdentifierManage: 'identyfikatory zbiorcze',
  VatUeManage: 'VAT UE',
}

export interface KsefGrantItem {
  id: string
  scope: string
  scopePl: string
  canDelegate: boolean
  startDate: string | null
  description: string | null
}

export interface KsefGrantGroup {
  key: string
  kind: 'person' | 'entity'
  name: string
  idType: string
  /** identyfikator zamaskowany: PESEL / NIP pokazujemy tylko końcówkę */
  idMasked: string
  permissions: KsefGrantItem[]
  /** dopasowana osoba w MiSK (po imieniu i nazwisku) */
  misk: { userId: string; name: string; role: string; roleLabel: string; invoices: boolean; ksef: boolean } | null
}

export interface MiskMember {
  userId: string
  name: string
  role: string
  roleLabel: string
  invoices: boolean
  ksef: boolean
  /** czy w KSeF jest dla tej osoby jakieś uprawnienie (po imieniu i nazwisku) */
  inKsef: boolean
}

export function maskId(type: string, value: string): string {
  const v = String(value ?? '')
  if (type === 'Fingerprint') return `certyfikat …${v.slice(-6)}`
  return `${type === 'Pesel' ? 'PESEL' : type === 'Nip' ? 'NIP' : type} •••••${v.slice(-4)}`
}

export const normName = (s: string) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ')

/** Surowa lista z KSeF → grupy „kto” z listą uprawnień */
export function groupGrants(raw: any[]): KsefGrantGroup[] {
  const map = new Map<string, KsefGrantGroup>()
  for (const p of raw) {
    const type = String(p?.authorizedIdentifier?.type ?? '')
    const value = String(p?.authorizedIdentifier?.value ?? '')
    if (!p?.id || !type) continue
    const key = `${type}:${value}`
    const person = p?.subjectPersonDetails
    const entity = p?.subjectEntityDetails
    const name = person
      ? `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
      : (entity?.fullName ?? (type === 'Nip' ? 'Podmiot' : 'Osoba'))
    let g = map.get(key)
    if (!g) {
      g = {
        key,
        kind: entity || (type === 'Nip' && !person) ? 'entity' : 'person',
        name,
        idType: type,
        idMasked: maskId(type, value),
        permissions: [],
        misk: null,
      }
      map.set(key, g)
    }
    const scope = String(p.permissionScope ?? '')
    g.permissions.push({
      id: String(p.id),
      scope,
      scopePl: SCOPE_PL[scope] ?? scope,
      canDelegate: !!p.canDelegate,
      startDate: p.startDate ?? null,
      description: p.description ?? null,
    })
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/** Wszystkie aktywne uprawnienia w kontekście (strony po 100) */
export async function fetchGrants(accessToken: string): Promise<any[]> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const out: any[] = []
  for (let page = 0; page < 10; page++) {
    const { data } = await ksefHttp.post(
      `${KSEF_BASE}/permissions/query/persons/grants`,
      { queryType: 'PermissionsInCurrentContext', permissionState: 'Active' },
      { headers, params: { pageOffset: page, pageSize: 100 } },
    )
    out.push(...(data?.permissions ?? []))
    if (!data?.hasMore) break
  }
  return out
}

/** Odebranie uprawnień o podanych id (wymaga CredentialsManage) */
export async function revokeGrants(
  accessToken: string,
  ids: string[],
): Promise<{ removed: string[]; failed: { id: string; error: string }[] }> {
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }
  const removed: string[] = []
  const failed: { id: string; error: string }[] = []
  for (const id of ids.slice(0, 50)) {
    try {
      await ksefHttp.delete(`${KSEF_BASE}/permissions/common/grants/${encodeURIComponent(id)}`, { headers })
      removed.push(id)
    } catch (e: any) {
      const d = e?.response?.data
      failed.push({
        id,
        error: d?.exception?.exceptionDetailList?.[0]?.exceptionDescription || d?.title || e?.message || 'błąd',
      })
    }
  }
  return { removed, failed }
}

const canRead = (p: string[]) => p.some(x => ['Owner', 'CredentialsRead', 'CredentialsManage'].includes(x))
const canManage = (p: string[]) => p.some(x => ['Owner', 'CredentialsManage'].includes(x))

/**
 * Dostęp do KSeF z prawem do uprawnień – z zapisanych tokenów firmy (i tokenu osoby, która pyta).
 * Zwraca null, gdy żaden zapisany token nie ma takiego prawa (wtedy logowanie właściciela: Profil Zaufany).
 */
export async function storedPermissionsAccess(
  companyId: string,
  nip: string,
  userId: string | null,
  need: 'read' | 'manage',
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const sel = 'id, kind, user_id, user_name, encrypted, permissions'
  const { data: company } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select(sel)
      .eq('company_id', companyId)
      .eq('kind', 'company_token')
      .is('revoked_at', null),
  )
  // bez osoby (odświeżanie w tle) – tylko token firmy
  const { data: mine } = userId
    ? await supabase
        .from('ksef_credentials')
        .select(sel)
        .eq('company_id', companyId)
        .eq('kind', 'user_token')
        .eq('user_id', String(userId))
        .is('revoked_at', null)
    : { data: [] as any[] }
  const data = [...(mine ?? []), ...(company ?? [])]
  const ok = need === 'read' ? canRead : canManage
  for (const r of data ?? []) {
    // znane uprawnienia z ostatniego logowania; puste = nie wiemy, próbujemy
    const known: string[] = Array.isArray(r.permissions) ? r.permissions : []
    if (known.length && !ok(known)) continue
    const secret = openSecret(String(r.encrypted))
    if (!secret) continue
    const cred: StoredCredential = { id: r.id, kind: r.kind, userId: r.user_id, userName: r.user_name, secret }
    try {
      const client = createKsefClient({
        companyId,
        nip,
        environment: ksefEnvironment(),
        authMethod: 'certificate',
        canReceiveInvoices: true,
        canSendInvoices: true,
      })
      const a = await client.authenticateWith(nip, [fromStored(cred)])
      if (ok(a.permissions ?? [])) return a.accessToken
    } catch {
      /* następny */
    }
  }
  return null
}

/** Osoby z dostępem do firmy w MiSK */
export async function miskMembers(companyId: string): Promise<Omit<MiskMember, 'inKsef'>[]> {
  const supabase = createServiceRoleClient()
  const { data } = await readChecked(
    supabase
      .from('company_users')
      .select('user_id, role, permissions, users:user_id (name)')
      .eq('company_id', companyId),
  )
  return ((data ?? []) as any[]).map(r => {
    const perms = effectivePermissions(r.role, r.permissions) as string[]
    return {
      userId: String(r.user_id),
      name: r.users?.name ?? 'Nieznany użytkownik',
      role: r.role,
      roleLabel: roleLabel(r.role),
      invoices: perms.includes('invoices'),
      ksef: perms.includes('ksef'),
    }
  })
}

/** Zestawienie: uprawnienia z KSeF + kto z nich jest w MiSK, oraz osoby z MiSK bez uprawnień w KSeF */
export function compare(
  groups: KsefGrantGroup[],
  members: Omit<MiskMember, 'inKsef'>[],
): { groups: KsefGrantGroup[]; members: MiskMember[] } {
  const byName = new Map(members.map(m => [normName(m.name), m]))
  const matched = new Set<string>()
  for (const g of groups) {
    if (g.kind !== 'person') continue
    const m = byName.get(normName(g.name))
    if (m) {
      g.misk = {
        userId: m.userId,
        name: m.name,
        role: m.role,
        roleLabel: m.roleLabel,
        invoices: m.invoices,
        ksef: m.ksef,
      }
      matched.add(m.userId)
    }
  }
  return { groups, members: members.map(m => ({ ...m, inKsef: matched.has(m.userId) })) }
}

/* ───────────── Zapis listy na stałe (ksef_permission_snapshots, migracja 279) ───────────── */

export type SnapshotSource = 'token' | 'login' | 'auto'

export interface PermissionSnapshot {
  groups: KsefGrantGroup[]
  fetchedAt: string
  source: SnapshotSource
}

/** Do bazy bez pełnego PESEL/NIP: klucz grupy zamieniony na skrót, dopasowanie do MiSK liczone na nowo przy odczycie */
function forStorage(groups: KsefGrantGroup[]): KsefGrantGroup[] {
  return groups.map(g => ({ ...g, key: createHash('sha256').update(g.key).digest('hex').slice(0, 24), misk: null }))
}

/** Zapisuje listę uprawnień pobraną z KSeF (nadpisuje poprzednią). Błąd zapisu nie przerywa pokazania listy. */
export async function saveSnapshot(
  companyId: string,
  groups: KsefGrantGroup[],
  userId: string | null,
  source: SnapshotSource,
): Promise<string | null> {
  const fetchedAt = new Date().toISOString()
  const { error } = await createServiceRoleClient()
    .from('ksef_permission_snapshots')
    .upsert(
      {
        company_id: companyId,
        groups: forStorage(groups),
        fetched_at: fetchedAt,
        fetched_by: userId,
        source,
        auto_error: null,
        auto_checked_at: source === 'auto' ? fetchedAt : null,
      },
      { onConflict: 'company_id' },
    )
  if (error) {
    console.error('[ksef-permissions] zapis listy:', error.message)
    return null
  }
  return fetchedAt
}

export async function loadSnapshot(companyId: string): Promise<PermissionSnapshot | null> {
  const { data, error } = await createServiceRoleClient()
    .from('ksef_permission_snapshots')
    .select('groups, fetched_at, source')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error || !data || !data.fetched_at) return null
  return {
    groups: Array.isArray(data.groups) ? (data.groups as KsefGrantGroup[]) : [],
    fetchedAt: String(data.fetched_at),
    source: data.source as SnapshotSource,
  }
}

/**
 * Ciche odświeżanie w tle (codzienny cron): firmy z aktywnym tokenem KSeF, których zapisana lista ma ponad ~20 h
 * (albo nie ma jej wcale). Token bez prawa „Przeglądanie uprawnień” jest pomijany (zapisujemy powód, ponowna próba za tydzień).
 */
export async function runKsefPermissionsRefresh(deadline: number, max = 40) {
  const supabase = createServiceRoleClient()
  const { data: creds } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('company_id')
      .eq('kind', 'company_token')
      .is('revoked_at', null)
      .not('company_id', 'is', null),
  )
  const ids = [...new Set(((creds ?? []) as { company_id: string }[]).map(r => String(r.company_id)))]
  if (!ids.length) return { checked: 0, saved: 0, skipped: 0, failed: 0 }
  const { data: snaps } = await readChecked(
    supabase
      .from('ksef_permission_snapshots')
      .select('company_id, fetched_at, auto_error, auto_checked_at')
      .in('company_id', ids),
  )
  const byId = new Map(((snaps ?? []) as any[]).map(r => [String(r.company_id), r]))
  const now = Date.now()
  const due = ids.filter(id => {
    const s = byId.get(id)
    if (!s) return true
    if (s.fetched_at && now - new Date(s.fetched_at).getTime() < 20 * 3600_000) return false
    // token bez prawa przeglądania uprawnień: nie męczymy KSeF codziennie
    if (s.auto_error && s.auto_checked_at && now - new Date(s.auto_checked_at).getTime() < 7 * 24 * 3600_000)
      return false
    return true
  })
  const { data: companies } = due.length
    ? await supabase
        .from('companies')
        .select('id, nip, is_demo')
        .in('id', due.slice(0, max * 2))
        .is('deleted_at', null) // firmy usunięte (miękko) – bez zapytań do KSeF
    : { data: [] as any[] }
  let checked = 0,
    saved = 0,
    skipped = 0,
    failed = 0
  for (const c of (companies ?? []) as { id: string; nip: string | null; is_demo?: boolean }[]) {
    if (checked >= max || Date.now() > deadline) break
    const nip = String(c.nip ?? '').replace(/\D/g, '')
    if (c.is_demo || nip.length !== 10) {
      skipped++
      continue
    }
    checked++
    try {
      const token = await storedPermissionsAccess(c.id, nip, null, 'read')
      if (!token) throw new Error('Token firmy nie ma w KSeF prawa „Przeglądanie uprawnień”')
      if (await saveSnapshot(c.id, groupGrants(await fetchGrants(token)), null, 'auto')) saved++
    } catch (e) {
      failed++
      const msg = (e as Error).message?.slice(0, 300) || 'Błąd'
      // zapamiętaj powód bez kasowania ostatniej dobrej listy
      if (byId.has(c.id))
        await supabase
          .from('ksef_permission_snapshots')
          .update({ auto_error: msg, auto_checked_at: new Date().toISOString() })
          .eq('company_id', c.id)
      else
        await supabase.from('ksef_permission_snapshots').insert({
          company_id: c.id,
          groups: [],
          fetched_at: null,
          source: 'auto',
          auto_error: msg,
          auto_checked_at: new Date().toISOString(),
        })
    }
  }
  return { checked, saved, skipped, failed, due: due.length }
}
