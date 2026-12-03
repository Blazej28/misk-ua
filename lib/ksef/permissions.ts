/**
 * Uprawnienia nadane w KSeF w kontekście NIP firmy (kto: osoba / podmiot, co może) zestawione z dostępami w MiSK.
 * Odczyt wymaga w KSeF „Przeglądania uprawnień” (CredentialsRead) albo „Zarządzania uprawnieniami”,
 * odebranie – „Zarządzania uprawnieniami” (CredentialsManage). Tylko serwer.
 */
import axios from 'axios'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient, fromStored } from '@/lib/ksef/ksef-client'
import { openSecret, type StoredCredential } from '@/lib/ksef/credentials'
import { effectivePermissions, roleLabel } from '@/lib/team'

const KSEF_BASE = 'https://api.ksef.mf.gov.pl/v2'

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
    const name = person ? `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() : entity?.fullName ?? (type === 'Nip' ? 'Podmiot' : 'Osoba')
    let g = map.get(key)
    if (!g) {
      g = { key, kind: entity || (type === 'Nip' && !person) ? 'entity' : 'person', name, idType: type, idMasked: maskId(type, value), permissions: [], misk: null }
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
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' }
  const out: any[] = []
  for (let page = 0; page < 10; page++) {
    const { data } = await axios.post(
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
export async function revokeGrants(accessToken: string, ids: string[]): Promise<{ removed: string[]; failed: { id: string; error: string }[] }> {
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }
  const removed: string[] = []
  const failed: { id: string; error: string }[] = []
  for (const id of ids.slice(0, 50)) {
    try {
      await axios.delete(`${KSEF_BASE}/permissions/common/grants/${encodeURIComponent(id)}`, { headers })
      removed.push(id)
    } catch (e: any) {
      const d = e?.response?.data
      failed.push({ id, error: d?.exception?.exceptionDetailList?.[0]?.exceptionDescription || d?.title || e?.message || 'błąd' })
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
export async function storedPermissionsAccess(companyId: string, nip: string, userId: string, need: 'read' | 'manage'): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const sel = 'id, kind, user_id, user_name, encrypted, permissions'
  const { data: company } = await supabase.from('ksef_credentials').select(sel).eq('company_id', companyId).eq('kind', 'company_token').is('revoked_at', null)
  const { data: mine } = await supabase
    .from('ksef_credentials')
    .select(sel)
    .eq('company_id', companyId)
    .eq('kind', 'user_token')
    .eq('user_id', String(userId))
    .is('revoked_at', null)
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
      const client = createKsefClient({ companyId, nip, environment: 'production', authMethod: 'certificate', canReceiveInvoices: true, canSendInvoices: true })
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
  const { data } = await supabase.from('company_users').select('user_id, role, permissions, users:user_id (name)').eq('company_id', companyId)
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
export function compare(groups: KsefGrantGroup[], members: Omit<MiskMember, 'inKsef'>[]): { groups: KsefGrantGroup[]; members: MiskMember[] } {
  const byName = new Map(members.map(m => [normName(m.name), m]))
  const matched = new Set<string>()
  for (const g of groups) {
    if (g.kind !== 'person') continue
    const m = byName.get(normName(g.name))
    if (m) {
      g.misk = { userId: m.userId, name: m.name, role: m.role, roleLabel: m.roleLabel, invoices: m.invoices, ksef: m.ksef }
      matched.add(m.userId)
    }
  }
  return { groups, members: members.map(m => ({ ...m, inKsef: matched.has(m.userId) })) }
}
