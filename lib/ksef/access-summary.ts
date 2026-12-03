/**
 * „Kto ma jaki dostęp do KSeF” dla jednej firmy – dane do karty w Integracje → KSeF i do czerwonego paska
 * przy wysyłce. Tylko serwer.
 */
import { X509Certificate } from 'crypto'
import { accountantIds, openSecret, type CredentialCheck } from '@/lib/ksef/credentials'
import { ksefCredentials } from '@/lib/ksef/ksef-client'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

export interface AccessRow {
  id: string | null
  source: 'company_token' | 'accountant_cert' | 'platform'
  who: string
  read: boolean | null
  write: boolean | null
  /** czy dane przyszły ze sprawdzenia w KSeF */
  checked: boolean
  permissions: string[]
  checkedAt: string | null
  validUntil: string | null
  addedBy: string | null
  addedAt: string | null
  error: string | null
  note: string
  canRemove: boolean
}

export interface AccessSummary {
  rows: AccessRow[]
  canDownload: boolean
  downloadVia: string | null
  canSend: boolean
  sendVia: string | null
  /** pobieranie działa, wysyłka nie – czerwony komunikat */
  sendMissing: boolean
  me: { isAccountant: boolean; hasCert: boolean; canManageToken: boolean }
}

const PERM_PL: Record<string, string> = {
  Owner: 'właściciel (pełny dostęp)',
  InvoiceRead: 'przeglądanie faktur',
  InvoiceWrite: 'wystawianie faktur',
  CredentialsManage: 'zarządzanie uprawnieniami',
  CredentialsRead: 'przeglądanie uprawnień',
  Introspection: 'historia sesji (UPO)',
  SubunitManage: 'jednostki podrzędne',
  EnforcementOperations: 'egzekucja',
}
export function permissionsPl(p: string[]): string {
  return p.map(x => PERM_PL[x] ?? x).join(', ')
}

function certValidTo(sealed: string): string | null {
  const s = openSecret(sealed)
  if (!s || s.type !== 'certificate') return null
  try {
    return new Date(new X509Certificate(s.certPem).validTo).toISOString()
  } catch {
    return null
  }
}

export async function accessSummary(
  supabase: Supa,
  companyId: string,
  me: { id: string; canManageToken: boolean },
): Promise<AccessSummary> {
  const rows: AccessRow[] = []
  const accIds = await accountantIds(supabase, companyId)
  const isAccountant = accIds.includes(String(me.id))

  const { data: tokens } = await supabase
    .from('ksef_credentials')
    .select('id, user_name, can_read, can_write, permissions, company_checks, last_used_at, last_error, created_at, valid_until')
    .eq('kind', 'company_token')
    .eq('company_id', companyId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  for (const t of tokens ?? []) {
    const c = (t.company_checks ?? {})[companyId] as CredentialCheck | undefined
    rows.push({
      id: t.id,
      source: 'company_token',
      who: 'Firma – własny token KSeF',
      read: !!t.can_read,
      write: !!t.can_write,
      checked: true,
      permissions: c?.permissions ?? t.permissions ?? [],
      checkedAt: c?.at ?? t.last_used_at ?? t.created_at,
      validUntil: t.valid_until ?? null,
      addedBy: t.user_name ?? null,
      addedAt: t.created_at,
      error: c?.error ?? t.last_error ?? null,
      note: 'Token firmy na jej NIP. Firma może go w każdej chwili unieważnić w KSeF.',
      canRemove: me.canManageToken,
    })
  }

  let hasCert = false
  if (accIds.length) {
    const { data: certs } = await supabase
      .from('ksef_credentials')
      .select('id, user_id, user_name, encrypted, consent_at, permissions, company_checks, last_error, created_at')
      .eq('kind', 'accountant_cert')
      .in('user_id', accIds)
      .is('revoked_at', null)
      .order('created_at', { ascending: false })
    for (const c of certs ?? []) {
      if (String(c.user_id) === String(me.id)) hasCert = true
      const chk = (c.company_checks ?? {})[companyId] as CredentialCheck | undefined
      rows.push({
        id: c.id,
        source: 'accountant_cert',
        who: `Księgowa ${c.user_name ?? ''} – certyfikat KSeF`.replace('  ', ' '),
        read: chk && !chk.error ? chk.read : null,
        write: chk && !chk.error ? chk.write : null,
        checked: !!chk && !chk.error,
        permissions: chk?.permissions ?? [],
        checkedAt: chk?.at ?? null,
        validUntil: certValidTo(c.encrypted),
        addedBy: c.user_name ?? null,
        addedAt: c.created_at,
        error: chk?.error ?? null,
        note: c.consent_at
          ? 'Pobiera faktury tej firmy (jeśli firma dała w KSeF uprawnienie księgowej lub jej biuru). Wysyła tylko wtedy, gdy kliknie ona sama.'
          : 'Bez zgody księgowej na pobieranie dla klientów – używany tylko, gdy wysyła ona sama.',
        canRemove: String(c.user_id) === String(me.id),
      })
    }
  }

  const { data: integ } = await supabase
    .from('ksef_integrations')
    .select('connection_status, can_receive_invoices, can_send_invoices, last_verified_at')
    .eq('company_id', companyId)
    .maybeSingle()
  if (ksefCredentials().length && integ && integ.connection_status === 'connected') {
    rows.push({
      id: null,
      source: 'platform',
      who: 'Dotychczasowe połączenie MiSK (okres przejściowy)',
      read: !!integ.can_receive_invoices,
      write: !!integ.can_send_invoices,
      checked: true,
      permissions: [],
      checkedAt: integ.last_verified_at ?? null,
      validUntil: null,
      addedBy: null,
      addedAt: null,
      error: null,
      note: 'Uprawnienie nadane wcześniej programowi. Zastąp je własnym tokenem firmy albo certyfikatem księgowej.',
      canRemove: false,
    })
  }

  const down = rows.find(r => r.read && !r.error && (r.source !== 'accountant_cert' || r.note.startsWith('Pobiera')))
  const sendRow =
    rows.find(r => r.source === 'company_token' && r.write && !r.error) ??
    rows.find(r => r.source === 'accountant_cert' && r.canRemove && r.write && !r.error) ??
    rows.find(r => r.source === 'platform' && r.write)
  return {
    rows,
    canDownload: !!down,
    downloadVia: down?.who ?? null,
    canSend: !!sendRow,
    sendVia: sendRow?.who ?? null,
    sendMissing: !sendRow,
    me: { isAccountant, hasCert, canManageToken: me.canManageToken },
  }
}
