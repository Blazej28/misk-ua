/**
 * „Kto ma jaki dostęp do KSeF” dla jednej firmy – dane do karty w Integracje → KSeF i do czerwonego paska
 * przy wysyłce. Tylko serwer.
 */
import { readChecked } from '@/lib/supabase/checked'
import { X509Certificate } from 'crypto'
import { accountantIds, openSecret, type CredentialCheck } from '@/lib/ksef/credentials'
import { ksefCredentials } from '@/lib/ksef/ksef-client'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

export interface AccessRow {
  id: string | null
  source: 'company_token' | 'accountant_cert' | 'user_token' | 'platform'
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
  /** firma wymaga wysyłki tylko własnym tokenem osoby */
  sendOwnTokenOnly: boolean
  me: {
    isAccountant: boolean
    hasCert: boolean
    canManageToken: boolean
    hasOwnToken: boolean
    ownTokenCanSend: boolean
    /** ta osoba dodała token firmy z prawem wystawiania (w KSeF jest jego autorem) */
    authorOfCompanyToken: boolean
    /** ważna do – tymczasowa zgoda właściciela na wysyłkę tokenem firmy */
    sendPassUntil: string | null
  }
  /** tymczasowe zgody na wysyłkę tokenem firmy (ważne i ostatnie, jako historia) – tylko dla właściciela / administratora */
  sendPasses: SendPass[]
  /** osoby w firmie (do wyboru w zgodzie) – tylko dla właściciela / administratora */
  members: { userId: string; name: string; hasOwnToken: boolean }[]
}

export interface SendPass {
  id: string
  userId: string
  userName: string | null
  grantedByName: string | null
  reason: string | null
  validUntil: string
  createdAt: string
  revokedAt: string | null
  revokedByName: string | null
  usedCount: number
  lastUsedAt: string | null
  active: boolean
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

/** Czy zapisany dostęp to certyfikat KSeF (a nie token) */
function isCertificate(sealed: string | null | undefined): boolean {
  return !!sealed && openSecret(sealed)?.type === 'certificate'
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

  const { data: tokens } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select(
        'id, user_id, user_name, can_read, can_write, permissions, company_checks, last_used_at, last_error, created_at, valid_until, encrypted',
      )
      .eq('kind', 'company_token')
      .eq('company_id', companyId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  )
  for (const t of tokens ?? []) {
    const c = (t.company_checks ?? {})[companyId] as CredentialCheck | undefined
    rows.push({
      id: t.id,
      source: 'company_token',
      who: isCertificate(t.encrypted)
        ? t.user_name
          ? `Certyfikat KSeF firmy – dodał(a) w MiSK: ${t.user_name}`
          : 'Certyfikat KSeF firmy'
        : t.user_name
          ? `Token firmy – dodał(a) w MiSK: ${t.user_name}`
          : 'Token firmy',
      read: !!t.can_read,
      write: !!t.can_write,
      checked: true,
      permissions: c?.permissions ?? t.permissions ?? [],
      checkedAt: c?.at ?? t.last_used_at ?? t.created_at,
      validUntil: t.valid_until ?? null,
      addedBy: t.user_name ?? null,
      addedAt: t.created_at,
      error: c?.error ?? t.last_error ?? null,
      note: isCertificate(t.encrypted)
        ? 'Certyfikat KSeF firmy (zapisany zaszyfrowany) – działa do końca swojej ważności, bez tokenów. Pobiera faktury dla wszystkich w MiSK. Wysyła nim tylko osoba, która go dodała. Usunięcie tutaj kasuje go z MiSK.'
        : 'Token na NIP firmy – pobiera faktury dla wszystkich w MiSK. Wysyła nim tylko osoba, która go dodała (w KSeF jest jego autorem). Firma może go w każdej chwili unieważnić w KSeF.',
      canRemove: me.canManageToken,
    })
  }

  // Własne tokeny osób (każda osoba wysyła swoim tokenem; w KSeF autorem jest ta osoba)
  let hasOwnToken = false
  let ownTokenCanSend = false
  let myTokenId: string | null = null
  const { data: userTokens } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select(
        'id, user_id, user_name, can_read, can_write, permissions, company_checks, last_used_at, last_error, created_at, valid_until, encrypted',
      )
      .eq('kind', 'user_token')
      .eq('company_id', companyId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  )
  for (const t of userTokens ?? []) {
    const c = (t.company_checks ?? {})[companyId] as CredentialCheck | undefined
    const mine = String(t.user_id) === String(me.id)
    const expired = !!t.valid_until && Date.parse(t.valid_until) < Date.now()
    const error = expired
      ? isCertificate(t.encrypted)
        ? 'Certyfikat wygasł – wygeneruj nowy w KSeF i połącz się nim („Mój token KSeF”)'
        : 'Token wygasł – utwórz nowy („Mój token KSeF”)'
      : (c?.error ?? t.last_error ?? null)
    if (mine) {
      hasOwnToken = true
      if (t.can_write && !error && !ownTokenCanSend) {
        ownTokenCanSend = true
        myTokenId = t.id
      }
    }
    rows.push({
      id: t.id,
      source: 'user_token',
      who: `${t.user_name ?? 'Osoba'} – ${isCertificate(t.encrypted) ? 'własny certyfikat KSeF' : 'własny token KSeF'}`,
      read: !!t.can_read,
      write: !!t.can_write,
      checked: true,
      permissions: c?.permissions ?? t.permissions ?? [],
      checkedAt: c?.at ?? t.last_used_at ?? t.created_at,
      validUntil: t.valid_until ?? null,
      addedBy: t.user_name ?? null,
      addedAt: t.created_at,
      error,
      note: 'Token tej osoby na NIP firmy. Gdy ona wysyła fakturę, w KSeF jest zapisana jako wysyłająca. Gdy ma prawo przeglądania, pobiera faktury dla całej firmy.',
      canRemove: mine || me.canManageToken,
    })
  }

  let hasCert = false
  if (accIds.length) {
    const { data: certs } = await readChecked(
      supabase
        .from('ksef_credentials')
        .select('id, user_id, user_name, encrypted, consent_at, permissions, company_checks, last_error, created_at')
        .eq('kind', 'accountant_cert')
        .in('user_id', accIds)
        .is('revoked_at', null)
        .order('created_at', { ascending: false }),
    )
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

  const { data: integ } = await readChecked(
    supabase
      .from('ksef_integrations')
      .select('connection_status, can_receive_invoices, can_send_invoices, last_verified_at')
      .eq('company_id', companyId)
      .maybeSingle(),
  )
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

  // Wysyłka zawsze tylko własnym dostępem osoby (od 4.12.2026); pobieranie wspólne dla firmy – także tokenem dowolnej osoby
  const ownOnly = true

  const down = rows.find(r => r.read && !r.error && (r.source !== 'accountant_cert' || r.note.startsWith('Pobiera')))
  // Wysyłka z perspektywy osoby, która ogląda kartę
  const myToken = myTokenId ? rows.find(r => r.id === myTokenId) : undefined
  const myCert = rows.find(r => r.source === 'accountant_cert' && r.canRemove && r.write && !r.error)
  const now = Date.now()

  let members: AccessSummary['members'] = []
  if (me.canManageToken) {
    const { data: cu } = await readChecked(
      supabase.from('company_users').select('user_id, users:user_id (name, email)').eq('company_id', companyId),
    )
    const withToken = new Set(
      [...((userTokens ?? []) as any[]), ...((tokens ?? []) as any[])]
        .filter(t => t.user_id && t.can_write && !(t.valid_until && Date.parse(t.valid_until) < now))
        .map(t => String(t.user_id)),
    )
    members = ((cu ?? []) as any[]).map(r => ({
      userId: String(r.user_id),
      name: r.users?.name ?? r.users?.email ?? 'Nieznany użytkownik',
      hasOwnToken: withToken.has(String(r.user_id)),
    }))
  }

  // Token firmy dodany przez osobę, która ogląda kartę – w KSeF jest jego autorem, więc to też jej „własny” token
  const myCompanyTokenIds = new Set(
    ((tokens ?? []) as any[]).filter(t => String(t.user_id) === String(me.id)).map(t => String(t.id)),
  )
  const myCompanyRow = rows.find(
    r => r.source === 'company_token' && r.write && !r.error && r.id && myCompanyTokenIds.has(String(r.id)),
  )
  const myCompanyAsOwn = myCompanyRow
    ? { ...myCompanyRow, who: `${myCompanyRow.who} (dodany przez Ciebie – w KSeF jesteś jego autorem)` }
    : undefined

  const sendRow = myToken ?? myCert ?? myCompanyAsOwn
  return {
    rows,
    canDownload: !!down,
    downloadVia: down?.who ?? null,
    canSend: !!sendRow,
    sendVia: sendRow?.who ?? null,
    sendMissing: !sendRow,
    sendOwnTokenOnly: ownOnly,
    me: {
      isAccountant,
      hasCert,
      canManageToken: me.canManageToken,
      hasOwnToken,
      ownTokenCanSend,
      sendPassUntil: null,
      authorOfCompanyToken: !!myCompanyRow,
    },
    // Tymczasowe zgody na wysyłkę tokenem firmy są wyłączone (wysyłka tylko własnym tokenem)
    sendPasses: [],
    members,
  }
}
