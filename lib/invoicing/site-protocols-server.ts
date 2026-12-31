import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { ACCOUNTANT_HIDDEN_MESSAGE, accountantBlockedModule } from '@/lib/auth/accountant-hidden'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser, type SessionUser } from '@/lib/session'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { isInternalWriter, siteProtocolNumber, type SiteProtocol } from './site-protocols'
import { effectivePermissions } from '@/lib/team'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/**
 * Dostęp do protokołów robót (site_protocols):
 * - firma (Właściciel, Administrator, Fakturzysta… czyli kto widzi faktury) widzi wszystkie protokoły firmy,
 * - protokolant widzi WYŁĄCZNIE protokoły, które sam sporządził w firmie, do której go zaproszono
 *   (aktywny wiersz protocol_writers). Protokolant nie jest członkiem firmy (company_users),
 *   więc żadna inna trasa API nie da mu dostępu do danych firmy.
 */

export const SIGNED_BUCKET = 'invoice-attachments'
export const SIGNED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const SIGNED_MAX_BYTES = 20 * 1024 * 1024

export interface WriterRow {
  id: string
  company_id: string
  user_id: string | null
  name: string
  email: string | null
  defaults: Record<string, unknown>
  status: 'invited' | 'active' | 'revoked'
}

type Fail = { error: NextResponse }
const fail = (status: number, error: string): Fail => ({
  error: NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } }),
})

/** Aktywne miejsca, w których zalogowana osoba jest protokolantem. */
export async function writerMemberships(userId: string): Promise<(WriterRow & { company_name: string })[]> {
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, defaults, status, companies!inner(name, deleted_at)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('companies.deleted_at', null)
  const rows = ((data ?? []) as unknown as (WriterRow & { companies: { name: string } })[]).map(
    ({ companies, ...w }) => ({ ...w, company_name: companies?.name ?? '' }),
  )
  // Protokolant z własnej firmy: tylko dopóki ma w niej uprawnienie do protokołów
  const internal = rows.filter(w => isInternalWriter(w.defaults))
  if (!internal.length) return rows
  const allowed = await ownProtocolCompanies(userId)
  return rows.filter(w => !isInternalWriter(w.defaults) || allowed.has(w.company_id))
}

const PROTOCOL_EXCLUDED_ROLES = ['accountant', 'accountant_admin']

/**
 * Firmy, w których osoba może sporządzać protokoły jako „protokolant z własnej firmy”: rola inna niż Księgowa
 * i uprawnienie „Protokoły” albo „Wystawianie faktur” (Właściciel ma je zawsze). canApprove = może też zatwierdzać.
 * explicit = uprawnienie „Protokoły” zaznaczone w Dostępach firmy (bez Właściciela) – wtedy panel protokołów
 * pojawia się od razu, bez klikania „Wystaw protokół”.
 */
export async function ownProtocolCompanies(
  userId: string,
): Promise<Map<string, { canApprove: boolean; explicit: boolean }>> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, role, permissions, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  const out = new Map<string, { canApprove: boolean; explicit: boolean }>()
  for (const r of (data ?? []) as unknown as { company_id: string; role: string; permissions: string[] | null }[]) {
    if (PROTOCOL_EXCLUDED_ROLES.includes(r.role)) continue
    const perms = effectivePermissions(r.role, r.permissions)
    if (!perms.includes('protocols') && !perms.includes('invoices')) continue
    const prev = out.get(r.company_id)
    out.set(r.company_id, {
      canApprove: (prev?.canApprove ?? false) || perms.includes('invoices'),
      // Tylko zaznaczone ręcznie (zapisane uprawnienia), nie domyślne roli
      explicit:
        (prev?.explicit ?? false) ||
        (r.role !== 'company_owner' &&
          perms.includes('protocols') &&
          Array.isArray(r.permissions) &&
          r.permissions.includes('protocols')),
    })
  }
  return out
}

/** Wiersz „protokolanta z własnej firmy” (tworzony przy pierwszym „Wystaw protokół” albo po nadaniu uprawnienia). */
export async function ensureOwnWriter(
  companyId: string,
  user: { id: string; name: string; email: string },
): Promise<{ id: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: existing } = await supabase
    .from('protocol_writers')
    .select('id, defaults, status')
    .eq('company_id', companyId)
    .eq('user_id', user.id)
    .neq('status', 'revoked')
    .maybeSingle()
  if (existing) {
    if (!isInternalWriter(existing.defaults) || existing.status !== 'active')
      await supabase
        .from('protocol_writers')
        .update({
          defaults: { ...((existing.defaults ?? {}) as Record<string, unknown>), internal: '1' },
          status: 'active',
          token: null,
        })
        .eq('id', existing.id as string)
    return { id: existing.id as string }
  }
  const { data, error } = await supabase
    .from('protocol_writers')
    .insert({
      company_id: companyId,
      user_id: user.id,
      name: user.name || user.email,
      email: user.email?.toLowerCase() ?? null,
      defaults: { internal: '1' },
      status: 'active',
      created_by: user.id,
      accepted_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (error) {
    // Dwa kliknięcia naraz: drugi wiersz blokuje unikalny indeks – bierzemy istniejący
    const { data: again } = await supabase
      .from('protocol_writers')
      .select('id')
      .eq('company_id', companyId)
      .eq('user_id', user.id)
      .neq('status', 'revoked')
      .maybeSingle()
    return again ? { id: again.id as string } : { error: safeErrorText(error.message) }
  }
  return { id: data.id as string }
}

/**
 * Protokół wysłany przez Właściciela / fakturzystę z własnej firmy nie czeka na zatwierdzenie przez samego siebie:
 * od razu „zatwierdzony” (można z niego wystawić fakturę). Pracownik z samym uprawnieniem „Protokoły” wysyła do zatwierdzenia.
 */
export async function ownWriterApproves(
  writer: Pick<WriterRow, 'company_id' | 'defaults'>,
  userId: string,
): Promise<boolean> {
  if (!isInternalWriter(writer.defaults)) return false
  return (await ownProtocolCompanies(userId)).get(writer.company_id)?.canApprove === true
}

/** Osoba z zaznaczonym uprawnieniem „Protokoły”: wiersze protokolanta w jej firmach powstają same (panel „Moje protokoły”). */
export async function ensureExplicitOwnWriters(user: { id: string; name: string; email: string }): Promise<void> {
  const companies = await ownProtocolCompanies(user.id)
  for (const [companyId, c] of companies) if (c.explicit) await ensureOwnWriter(companyId, user).catch(() => null)
}

/** Protokolant albo osoba z czekającym zaproszeniem na swój adres e-mail (zobaczy je w panelu protokołów). */
export async function isProtocolWriter(userId: string, email?: string | null): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .limit(1)
  if (data?.length) {
    // Same wiersze „z własnej firmy” liczą się tylko z aktualnym uprawnieniem (writerMemberships to sprawdza)
    if ((await writerMemberships(userId)).length) return true
  }
  for (const c of (await ownProtocolCompanies(userId)).values()) if (c.explicit) return true
  if (!email) return false
  return (await pendingWriterInvites(email)).length > 0
}

/** Zaproszenia protokolanta wysłane na ten adres e-mail, jeszcze nieprzyjęte (np. z drugiej firmy). */
export async function pendingWriterInvites(
  email: string,
): Promise<{ id: string; company_id: string; company_name: string; name: string }[]> {
  const mail = email.trim().toLowerCase()
  if (!mail) return []
  const { data } = await allRows(
    createServiceRoleClient()
      .from('protocol_writers')
      .select('id, company_id, name, companies!inner(name, deleted_at)')
      .eq('email', mail)
      .eq('status', 'invited')
      .is('user_id', null)
      .is('companies.deleted_at', null)
      .order('created_at', { ascending: false }),
  )
  return (
    (data ?? []) as unknown as { id: string; company_id: string; name: string; companies: { name: string } }[]
  ).map(r => ({
    id: r.id,
    company_id: r.company_id,
    company_name: r.companies?.name ?? '',
    name: r.name,
  }))
}

/** Przyjęcie zaproszenia przez zalogowaną osobę (wspólne dla linku i dla zaproszenia na e-mail). */
export async function acceptWriterInvite(
  inviteId: string,
  companyId: string,
  userId: string,
): Promise<{ ok: true } | { error: string; status: number }> {
  const supabase = createServiceRoleClient()
  // Ta sama osoba zaproszona drugi raz do tej samej firmy: zostaje jeden aktywny wpis
  const { data: existing } = await supabase
    .from('protocol_writers')
    .select('id')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()
  if (existing) {
    await supabase.from('protocol_writers').update({ status: 'revoked', token: null }).eq('id', inviteId)
    return { ok: true }
  }
  const { data, error } = await supabase
    .from('protocol_writers')
    .update({ user_id: userId, status: 'active', token: null, accepted_at: new Date().toISOString() })
    .eq('id', inviteId)
    .eq('status', 'invited')
    .select('id')
  if (error) return { error: safeErrorText(error.message), status: 500 }
  if (!data?.length) return { error: 'Zaproszenie zostało już użyte', status: 409 }
  return { ok: true }
}

/** Zalogowany protokolant w danej firmie. */
export async function requireWriter(
  companyId: string | null | undefined,
): Promise<{ user: SessionUser; writer: WriterRow } | Fail> {
  const user = await getSessionUser()
  if (!user) return fail(401, 'Zaloguj się ponownie')
  if (!companyId) return fail(400, 'Brak firmy')
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, defaults, status')
    .eq('company_id', companyId)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle()
  if (!data) return fail(403, 'Nie jesteś protokolantem tej firmy')
  if (isInternalWriter(data.defaults) && !(await ownProtocolCompanies(user.id)).has(companyId))
    return fail(403, 'Nie masz już uprawnienia do protokołów w tej firmie')
  // Firma wyłączyła moduł protokołów: nowych protokołów i próśb nie przyjmujemy (zapisane zostają)
  if (await moduleDisabledMessage(companyId, 'site_protocols'))
    return fail(403, 'Ta firma wyłączyła przyjmowanie protokołów w aplikacji. Skontaktuj się z nią bezpośrednio.')
  return { user, writer: data as WriterRow }
}

export async function loadSiteProtocol(id: string): Promise<SiteProtocol | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createServiceRoleClient().from('site_protocols').select('*').eq('id', id).maybeSingle()
  if (!data) return null
  return {
    ...(data as SiteProtocol),
    net_total: Number(data.net_total ?? 0),
    items: (data.items ?? []) as SiteProtocol['items'],
  }
}

/**
 * Protokół widziany przez protokolanta: jego własny albo (poza szkicem) każdy protokół jego zleceniodawcy w tej firmie
 * (ten sam NIP co w zaproszeniu). 404 dla pozostałych (bez zdradzania, że istnieją).
 */
export async function requireOwnProtocol(
  id: string,
  /** Zmiana (PATCH/DELETE/plik): tylko autor protokołu, bez gałęzi „ten sam NIP” (E-7, przegląd 15.12). */
  write = false,
): Promise<{ user: SessionUser; writer: WriterRow; protocol: SiteProtocol } | Fail> {
  const user = await getSessionUser()
  if (!user) return fail(401, 'Zaloguj się ponownie')
  const protocol = await loadSiteProtocol(id)
  if (!protocol) return fail(404, 'Nie znaleziono protokołu')
  const { data: ws } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, defaults, status')
    .eq('company_id', protocol.company_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
  let mine = (ws ?? []) as WriterRow[]
  // Protokolant z zespołu firmy bez uprawnienia do protokołów traci też dostęp do zapisanych protokołów (G-10)
  if (mine.some(w => isInternalWriter(w.defaults)) && !(await ownProtocolCompanies(user.id)).has(protocol.company_id))
    mine = mine.filter(w => !isInternalWriter(w.defaults))
  const own = mine.find(w => w.id === protocol.writer_id)
  if (own) return { user, writer: own, protocol }
  if (write) return fail(404, 'Nie znaleziono protokołu')
  const nip = String(protocol.client_nip ?? '').replace(/[^0-9A-Za-z]/g, '')
  const same = protocol.status !== 'draft' && nip ? mine.find(w => writerClientNip(w.defaults) === nip) : undefined
  if (same) return { user, writer: same, protocol }
  return fail(404, 'Nie znaleziono protokołu')
}

/** Protokół widziany przez firmę: odczyt dla każdego, kto widzi faktury; zmiany wymagają uprawnienia do wystawiania faktur. */
export async function requireCompanyProtocol(
  id: string,
  write = false,
): Promise<{ userId: string; protocol: SiteProtocol } | Fail> {
  const protocol = await loadSiteProtocol(id)
  if (!protocol) return fail(404, 'Nie znaleziono protokołu')
  const disabled = await moduleDisabledMessage(protocol.company_id, 'site_protocols')
  const g = await requireCompanyAccess(
    protocol.company_id,
    write
      ? { permission: 'invoices', module: 'site_protocols', write: true }
      : { view: 'invoices', module: 'site_protocols' },
  )
  if (g.error && g.error.status === 403) {
    // Brak dostępu do modułu ustawiony tej osobie w Dostępach firmy (albo tylko podgląd) – mówimy wprost
    const body = await g.error
      .clone()
      .json()
      .catch(() => null)
    if (
      typeof body?.error === 'string' &&
      /^(Moduł|Модуль|Ви не маєте доступу до модуля|Nie masz dostępu do modułu|Masz tylko podgląd modułu|Najpierw potwierdź wejście|Biuro jest zawieszone)/.test(
        body.error,
      )
    )
      return fail(403, body.error)
  }
  if (!g.error && disabled) return fail(403, disabled)
  if (!g.error && accountantBlockedModule(g.access.role, 'site_protocols')) return fail(403, ACCOUNTANT_HIDDEN_MESSAGE)
  if (g.error)
    return fail(
      g.error.status === 401 ? 401 : 404,
      g.error.status === 401 ? 'Zaloguj się ponownie' : 'Nie znaleziono protokołu',
    )
  return { userId: g.access.user.id, protocol }
}

/** Nowy protokół z kolejnym numerem PR/n/rok. */
export async function insertSiteProtocol(
  row: Record<string, unknown> & { company_id: string; protocol_date: string },
): Promise<{ id: string; number: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  // Protokół bez protokolanta dla zleceniodawcy, który ma „jedynego protokolanta” – trafia do niego
  if (!row.writer_id && typeof row.client_nip === 'string') {
    const sole = await writerForClient(row.company_id, row.client_nip, true)
    if (sole) row = { ...row, writer_id: sole.id }
  }
  // JDG: przedstawicielem wykonawcy jest zawsze właściciel
  const rep = await contractorRepresentative(row.company_id)
  if (rep.fixed) row = { ...row, contractor_representative: rep.name }
  else if (!String(row.contractor_representative ?? '').trim() && rep.name)
    row = { ...row, contractor_representative: rep.name }
  const year = Number(row.protocol_date.slice(0, 4))
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: last } = await supabase
      .from('site_protocols')
      .select('number_seq')
      .eq('company_id', row.company_id)
      .eq('number_year', year)
      .order('number_seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    const seq = ((last?.number_seq as number | undefined) ?? 0) + 1
    const { data, error } = await supabase
      .from('site_protocols')
      .insert({
        ...row,
        // Numer z dokumentu zleceniodawcy (protokół przeniesiony z „Moje dokumenty”) zostaje bez zmian
        number: typeof row.number === 'string' && row.number.trim() ? row.number.trim() : siteProtocolNumber(seq, year),
        number_seq: seq,
        number_year: year,
      })
      .select('id, number')
      .single()
    if (!error) return { id: data.id as string, number: data.number as string }
    if (!/duplicate key/i.test(error.message)) return { error: safeErrorText(error.message) }
  }
  return { error: 'Nie udało się nadać numeru protokołu, spróbuj ponownie' }
}

/**
 * „W imieniu działa (przedstawiciel wykonawcy)”: przy JDG zawsze właściciel (na stałe), w innych firmach
 * podpowiedź – osoba wpisana ostatnio (i lista wcześniej wpisanych do wyboru, pole można zmienić).
 * Właściciel JDG: konto prywatne z NIP-em firmy, wniosek „Załóż firmę”, a gdy ich brak – osoba najczęściej wpisywana.
 */
export async function contractorRepresentative(
  companyId: string,
): Promise<{ name: string | null; fixed: boolean; suggestions: string[] }> {
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: used }] = await Promise.all([
    supabase.from('companies').select('nip, legal_form').eq('id', companyId).maybeSingle(),
    supabase
      .from('site_protocols')
      .select('contractor_representative')
      .eq('company_id', companyId)
      .not('contractor_representative', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(200),
  ])
  const names = (used ?? [])
    .map(r =>
      String(r.contractor_representative ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(n => n && !/^[.…\s]+$/.test(n))
  const suggestions = [...new Set(names)].slice(0, 20)
  const jdg = !company?.legal_form || company.legal_form === 'jdg'
  if (!jdg) return { name: suggestions[0] ?? null, fixed: false, suggestions }
  let owner: string | null = null
  if (!owner && names.length) {
    const count = new Map<string, number>()
    for (const n of names) count.set(n, (count.get(n) ?? 0) + 1)
    owner = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }
  return { name: owner, fixed: !!owner, suggestions: owner ? [owner] : suggestions }
}

/** Dane firmy (wykonawcy) do podpowiedzi w nowym protokole. */
export async function companyBasics(companyId: string): Promise<{ name: string; nip: string | null }> {
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('name, nip')
    .eq('id', companyId)
    .maybeSingle()
  return { name: (data?.name as string) ?? '', nip: (data?.nip as string | null) ?? null }
}

/** Stan faktury do protokołu (protokolant widzi tylko numer i to, czy jest wystawiona). */
export async function invoiceStatusFor(
  invoiceIds: string[],
): Promise<
  Map<string, { number: string | null; status: string; gross_total: number | null; currency: string | null }>
> {
  const map = new Map<
    string,
    { number: string | null; status: string; gross_total: number | null; currency: string | null }
  >()
  if (!invoiceIds.length) return map
  const { data, error } = await rowsIn(invoiceIds, part =>
    createServiceRoleClient().from('sales_invoices').select('id, number, status, gross_total, currency').in('id', part),
  )
  if (error) throw new Error(error.message)
  for (const r of data ?? [])
    map.set(r.id as string, {
      number: r.number as string | null,
      status: r.status as string,
      gross_total: r.gross_total as number | null,
      currency: r.currency as string | null,
    })
  return map
}

/** Podpisany skan protokołu: krótkotrwały link do pobrania. */
export async function signedFileUrl(file: { path: string; name: string }, download: boolean): Promise<string | null> {
  const ascii =
    file.name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .replace(/Ł/g, 'L')
      .replace(/[^\w .()-]+/g, '_')
      .trim() || 'protokol'
  const { data } = await createServiceRoleClient()
    .storage.from(SIGNED_BUCKET)
    .createSignedUrl(file.path, 120, download ? { download: ascii } : undefined)
  return data?.signedUrl ?? null
}

export const safeFileName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(-100) || 'protokol'

/** Projekt widziany przez protokolanta: tylko to, czego potrzebuje do protokołu. */
export interface WriterProject {
  id: string
  name: string
  buyer_name: string | null
  buyer_nip: string | null
  contract_number: string | null
  status: string
  /** Umowy podpięte do projektu: protokolant je ogląda, ale nie zmienia. */
  contracts: WriterContract[]
}

export interface WriterContract {
  id: string
  contract_number: string | null
  contract_date: string | null
  subject: string | null
  counterparty_name: string | null
  file_name: string | null
  has_file: boolean
  status: string
}

/** NIP zleceniodawcy protokolanta z zaproszenia (same cyfry) albo null. */
export function writerClientNip(defaults: unknown): string | null {
  const raw = (defaults ?? {}) as Record<string, unknown>
  const nip = typeof raw.client_nip === 'string' ? raw.client_nip.replace(/[^0-9A-Za-z]/g, '') : ''
  return nip.length >= 8 ? nip : null
}

/**
 * Protokolant zleceniodawcy o tym NIP-ie: „jedyny protokolant”, a gdy soleOnly=false także
 * jedyny (niewycofany) protokolant z tym NIP-em w zaproszeniu. Przy kilku bez oznaczenia – null.
 */
export async function writerForClient(
  companyId: string,
  nip: string | null | undefined,
  soleOnly: boolean,
  name?: string | null,
): Promise<{ id: string; nip: string; name: string | null } | null> {
  const digits = (nip ?? '').replace(/[^0-9A-Za-z]/g, '')
  const key = clientNameKey(name)
  if (digits.length < 8 && !key) return null
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, defaults')
    .eq('company_id', companyId)
    .neq('status', 'revoked')
  // Po NIP-ie; gdy w dokumencie nie ma NIP-u – po nazwie zleceniodawcy z zaproszenia (bez cudzysłowów i wielkości liter)
  const mine = (data ?? []).filter(w => {
    const wNip = writerClientNip(w.defaults)
    if (!wNip) return false
    if (digits.length >= 8) return wNip === digits
    const wKey = clientNameKey(((w.defaults ?? {}) as Record<string, unknown>).client_name as string | null)
    return !!wKey && (wKey === key || (key.length >= 8 && (wKey.includes(key) || key.includes(wKey))))
  })
  const pick = (w: (typeof mine)[number]) => ({
    id: w.id as string,
    nip: writerClientNip(w.defaults)!,
    name: (((w.defaults ?? {}) as Record<string, unknown>).client_name as string | undefined) ?? null,
  })
  const sole = mine.filter(w => ((w.defaults ?? {}) as Record<string, unknown>).sole_writer === '1')
  if (sole.length === 1) return pick(sole[0])
  if (soleOnly || sole.length > 1) return null
  return mine.length === 1 ? pick(mine[0]) : null
}

/** Nazwa firmy do porównań: same litery i cyfry, małe litery. */
function clientNameKey(name: string | null | undefined): string {
  return (name ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

/**
 * Po oznaczeniu „jedyny protokolant”: zdejmuje oznaczenie z innych protokolantów tego zleceniodawcy
 * i przypisuje mu protokoły tego zleceniodawcy, które nie mają protokolanta.
 */
export async function applySoleWriter(writerId: string): Promise<void> {
  const supabase = createServiceRoleClient()
  const { data: w } = await supabase
    .from('protocol_writers')
    .select('id, company_id, defaults')
    .eq('id', writerId)
    .maybeSingle()
  const d = (w?.defaults ?? {}) as Record<string, unknown>
  const nip = writerClientNip(d)
  if (!w || !nip || d.sole_writer !== '1') return
  const { data: others } = await supabase
    .from('protocol_writers')
    .select('id, defaults')
    .eq('company_id', w.company_id as string)
    .neq('id', writerId)
  for (const o of others ?? []) {
    const od = (o.defaults ?? {}) as Record<string, unknown>
    if (od.sole_writer === '1' && writerClientNip(od) === nip) {
      const { sole_writer: _s, ...rest } = od
      await supabase
        .from('protocol_writers')
        .update({ defaults: rest })
        .eq('id', o.id as string)
    }
  }
  const { data: orphans } = await supabase
    .from('site_protocols')
    .select('id, client_nip')
    .eq('company_id', w.company_id as string)
    .is('writer_id', null)
    .limit(500)
  const ids = (orphans ?? [])
    .filter(p => String(p.client_nip ?? '').replace(/[^0-9A-Za-z]/g, '') === nip)
    .map(p => p.id as string)
  if (ids.length) await supabase.from('site_protocols').update({ writer_id: writerId }).in('id', ids)
}

/**
 * Projekty widoczne dla protokolantów (writer_id → projekty): przypisane przez firmę
 * oraz wszystkie projekty firmy dla zleceniodawcy z zaproszenia (ten sam NIP).
 */
export async function writerProjects(writerIds: string[]): Promise<Map<string, WriterProject[]>> {
  const map = new Map<string, WriterProject[]>()
  if (!writerIds.length) return map
  const { data } = await createServiceRoleClient()
    .from('protocol_writer_projects')
    .select(
      'writer_id, company_id, projects!inner(id, company_id, name, buyer_name, buyer_nip, contract_number, status)',
    )
    .in('writer_id', writerIds)
  for (const r of (data ?? []) as unknown as {
    writer_id: string
    company_id: string
    projects: WriterProject & { company_id: string }
  }[]) {
    // Przypisanie tylko w obrębie tej samej firmy
    if (!r.projects || r.projects.company_id !== r.company_id) continue
    const { company_id: _c, ...p } = r.projects
    map.set(r.writer_id, [...(map.get(r.writer_id) ?? []), { ...p, contracts: [] }])
  }
  // Projekty zleceniodawcy protokolanta (NIP z zaproszenia): widzi je wszystkie, ale tylko te – nic z innych zleceniodawców
  const { data: ws } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, defaults')
    .in('id', writerIds)
  for (const w of ws ?? []) {
    const nip = writerClientNip(w.defaults)
    // Protokolant z własnej firmy widzi wszystkie projekty firmy
    const internal = isInternalWriter(w.defaults)
    if (!nip && !internal) continue
    let q = createServiceRoleClient()
      .from('projects')
      .select('id, name, buyer_name, buyer_nip, contract_number, status')
      .eq('company_id', w.company_id as string)
    if (!internal) q = q.eq('buyer_nip', nip!)
    const { data: own } = await q.limit(500)
    const list = map.get(w.id as string) ?? []
    for (const p of (own ?? []) as Omit<WriterProject, 'contracts'>[])
      if (!list.some(x => x.id === p.id)) list.push({ ...p, contracts: [] })
    if (list.length) map.set(w.id as string, list)
  }
  const projectIds = [...new Set([...map.values()].flat().map(p => p.id))]
  if (projectIds.length) {
    const { data: cons } = await createServiceRoleClient()
      .from('project_contracts')
      .select(
        'id, project_id, contract_number, contract_date, subject, counterparty_name, file_name, storage_path, status, created_at',
      )
      .in('project_id', projectIds)
      .order('created_at', { ascending: true })
    for (const list of map.values())
      for (const p of list)
        p.contracts = (cons ?? [])
          .filter(c => c.project_id === p.id)
          // Zatwierdzone umowy pierwsze: z nich podstawiamy numer do protokołu
          .sort((a, b) => Number(a.status !== 'confirmed') - Number(b.status !== 'confirmed'))
          .map(c => ({
            id: c.id as string,
            contract_number: c.contract_number as string | null,
            contract_date: c.contract_date as string | null,
            subject: c.subject as string | null,
            counterparty_name: c.counterparty_name as string | null,
            file_name: c.file_name as string | null,
            has_file: !!c.storage_path,
            status: c.status as string,
          }))
  }
  for (const list of map.values())
    list.sort(
      (a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || a.name.localeCompare(b.name, 'pl'),
    )
  return map
}

/**
 * Projekt protokołu od protokolanta. Gdy firma przypisała mu projekty, protokół musi dotyczyć jednego z nich;
 * bez przypisanych projektów protokolant wpisuje budowę ręcznie (project_id = null).
 */
export async function writerProjectFor(
  writerId: string,
  raw: unknown,
  required: boolean,
): Promise<{ project: WriterProject | null } | { error: string }> {
  const list = (await writerProjects([writerId])).get(writerId) ?? []
  const id = typeof raw === 'string' && raw ? raw : null
  if (id) {
    const p = list.find(x => x.id === id)
    return p ? { project: p } : { error: 'Nie masz dostępu do tego projektu. Poproś firmę o dostęp.' }
  }
  if (required && list.length) return { error: 'Wybierz projekt, którego dotyczy protokół' }
  return { project: null }
}

/** Projekty firmy do wyboru przy przypisywaniu protokolantom (bez rozliczonych). */
export async function companyProjectList(
  companyId: string,
): Promise<{ id: string; name: string; buyer_name: string | null; status: string }[]> {
  const { data } = await allRows(
    createServiceRoleClient().from('projects').select('id, name, buyer_name, status').eq('company_id', companyId),
  )
  return ((data ?? []) as { id: string; name: string; buyer_name: string | null; status: string }[]).sort(
    (a, b) =>
      Number(a.status !== 'active') - Number(b.status !== 'active') ||
      a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' }),
  )
}

/** Ustawia projekty protokolanta (tylko projekty tej firmy). */
export async function setWriterProjects(
  writerId: string,
  companyId: string,
  rawIds: unknown,
  userId: string,
): Promise<{ ok: true } | { error: string }> {
  if (!Array.isArray(rawIds)) return { error: 'Nieprawidłowa lista projektów' }
  const wanted = [
    ...new Set(rawIds.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x))),
  ].slice(0, 500)
  const supabase = createServiceRoleClient()
  const { data: valid } = wanted.length
    ? await supabase.from('projects').select('id').eq('company_id', companyId).in('id', wanted)
    : { data: [] }
  const ids = (valid ?? []).map(r => r.id as string)
  if (ids.length !== wanted.length) return { error: 'Nie znaleziono części projektów' }
  const del = supabase.from('protocol_writer_projects').delete().eq('writer_id', writerId)
  const { error: e1 } = ids.length ? await del.not('project_id', 'in', `(${ids.join(',')})`) : await del
  if (e1) return { error: safeErrorText(e1.message) }
  if (ids.length) {
    const { error: e2 } = await supabase.from('protocol_writer_projects').upsert(
      ids.map(project_id => ({ writer_id: writerId, project_id, company_id: companyId, created_by: userId })),
      { onConflict: 'writer_id,project_id', ignoreDuplicates: true },
    )
    if (e2) return { error: safeErrorText(e2.message) }
  }
  return { ok: true }
}

/** Umowa projektu, do którego protokolant ma dostęp (tylko odczyt). 404 dla pozostałych. */
export async function requireWriterContract(
  contractId: string,
): Promise<{ storage_path: string | null; file_name: string | null; mime_type: string | null } | Fail> {
  const user = await getSessionUser()
  if (!user) return fail(401, 'Zaloguj się ponownie')
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) return fail(404, 'Nie znaleziono umowy')
  const supabase = createServiceRoleClient()
  const { data: c } = await supabase
    .from('project_contracts')
    .select('id, company_id, project_id, storage_path, file_name, mime_type')
    .eq('id', contractId)
    .maybeSingle()
  if (!c) return fail(404, 'Nie znaleziono umowy')
  const { data: w } = await supabase
    .from('protocol_writers')
    .select('id, defaults')
    .eq('company_id', c.company_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle()
  if (!w) return fail(404, 'Nie znaleziono umowy')
  // Protokolant z zespołu firmy po odebraniu uprawnienia do protokołów nie czyta już umów (audyt G-10, jak requireWriter)
  if (isInternalWriter(w.defaults) && !(await ownProtocolCompanies(user.id)).has(String(c.company_id)))
    return fail(404, 'Nie znaleziono umowy')
  const visible = (await writerProjects([w.id as string])).get(w.id as string) ?? []
  if (!visible.some(p => p.id === c.project_id)) return fail(404, 'Nie znaleziono umowy')
  return {
    storage_path: c.storage_path as string | null,
    file_name: c.file_name as string | null,
    mime_type: c.mime_type as string | null,
  }
}

/** Numer umowy w protokole do projektu: tylko spośród umów projektu (protokolant ich nie zmienia). */
export function contractNumberFor(project: WriterProject | null, wanted: unknown): string | null | undefined {
  if (!project) return undefined
  const nums = project.contracts.map(c => c.contract_number).filter((n): n is string => !!n)
  if (project.contract_number && !nums.includes(project.contract_number)) nums.push(project.contract_number)
  if (!nums.length) return undefined
  return typeof wanted === 'string' && nums.includes(wanted.trim()) ? wanted.trim() : nums[0]
}

/** Faktura, którą można podpiąć do protokołu (ręcznie albo automatycznie). */
export interface ProtocolInvoiceCandidate {
  id: string
  number: string | null
  status: string
  issue_date: string | null
  net_total: number
  gross_total: number
  buyer_name: string | null
  /** Ta sama wartość netto co protokół */
  same_net: boolean
  /** Faktura tylko w KSeF (wystawiona poza MiSK) */
  from_ksef: boolean
}

const nipDigits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')

/**
 * Faktury sprzedaży firmy do tego samego zleceniodawcy (NIP, a bez NIP – nazwa), nieanulowane
 * i niepodpięte do innego protokołu. Najpierw te z tą samą kwotą netto.
 */
export async function protocolInvoiceCandidates(
  p: Pick<SiteProtocol, 'id' | 'company_id' | 'client_nip' | 'client_name' | 'net_total'>,
): Promise<ProtocolInvoiceCandidate[]> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('sales_invoices')
    .select('id, number, status, issue_date, net_total, gross_total, buyer_name')
    .eq('company_id', p.company_id)
    .neq('status', 'cancelled')
    .order('issue_date', { ascending: false })
    .limit(60)
  const nip = nipDigits(p.client_nip)
  if (nip.length >= 8) q = q.eq('buyer_nip', nip)
  else if (p.client_name)
    q = q.ilike('buyer_name', `%${p.client_name.replace(/["%_]/g, ' ').trim().split(/\s+/).slice(0, 3).join('%')}%`)
  const { data } = await q
  const rows = data ?? []
  // Faktury sprzedaży pobrane z KSeF (np. wystawione przed MiSK) – bez tych, które są też w sales_invoices (ten sam numer)
  let kq = supabase
    .from('ksef_imported_invoices')
    .select('id, invoice_number, issue_date, net_amount, gross_amount, buyer_name, payment_status')
    .eq('company_id', p.company_id)
    .eq('subject_type', 'Subject1')
    .order('issue_date', { ascending: false })
    .limit(80)
  if (nip.length >= 8) kq = kq.eq('buyer_nip', nip)
  else if (p.client_name)
    kq = kq.ilike('buyer_name', `%${p.client_name.replace(/["%_]/g, ' ').trim().split(/\s+/).slice(0, 3).join('%')}%`)
  const { data: kdata } = await kq
  const salesNumbers = new Set(rows.map(r => String(r.number ?? '').trim()).filter(Boolean))
  const ksefRows = (kdata ?? []).filter(
    k => Number(k.net_amount ?? 0) > 0 && !salesNumbers.has(String(k.invoice_number ?? '').trim()),
  )
  if (!rows.length && !ksefRows.length) return []
  const [{ data: taken }, { data: takenK }] = await Promise.all([
    rows.length
      ? supabase
          .from('site_protocols')
          .select('id, invoice_id')
          .in(
            'invoice_id',
            rows.map(r => r.id as string),
          )
      : Promise.resolve({ data: [] as { id: string; invoice_id: string }[] }),
    ksefRows.length
      ? supabase
          .from('site_protocols')
          .select('id, ksef_invoice_id')
          .in(
            'ksef_invoice_id',
            ksefRows.map(r => r.id as string),
          )
      : Promise.resolve({ data: [] as { id: string; ksef_invoice_id: string }[] }),
  ])
  const busy = new Set((taken ?? []).filter(t => t.id !== p.id).map(t => t.invoice_id as string))
  const busyK = new Set((takenK ?? []).filter(t => t.id !== p.id).map(t => t.ksef_invoice_id as string))
  const net = Number(p.net_total ?? 0)
  const same = (v: unknown) => net > 0 && Math.abs(Number(v ?? 0) - net) < 0.01
  return [
    ...rows
      .filter(r => !busy.has(r.id as string))
      .map(r => ({
        id: r.id as string,
        number: (r.number as string | null) ?? null,
        status: r.status as string,
        issue_date: (r.issue_date as string | null) ?? null,
        net_total: Number(r.net_total ?? 0),
        gross_total: Number(r.gross_total ?? 0),
        buyer_name: (r.buyer_name as string | null) ?? null,
        same_net: same(r.net_total),
        from_ksef: false,
      })),
    ...ksefRows
      .filter(k => !busyK.has(k.id as string))
      .map(k => ({
        id: `${KSEF_PREFIX}${k.id}`,
        number: (k.invoice_number as string | null) ?? null,
        status: k.payment_status === 'paid' ? 'paid' : 'issued',
        issue_date: (k.issue_date as string | null) ?? null,
        net_total: Number(k.net_amount ?? 0),
        gross_total: Number(k.gross_amount ?? 0),
        buyer_name: (k.buyer_name as string | null) ?? null,
        same_net: same(k.net_amount),
        from_ksef: true,
      })),
  ].sort(
    (a, b) =>
      Number(b.same_net) - Number(a.same_net) || String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? '')),
  )
}

/** Prefiks id kandydata, gdy faktura jest tylko w KSeF (ksef_imported_invoices) */
export const KSEF_PREFIX = 'ksef:'

export interface ProtocolInvoiceInfo {
  id: string
  from_ksef: boolean
  number: string | null
  status: string
  gross_total: number | null
  currency: string | null
  ksef_number?: string | null
  /** Druga podpięta faktura (np. korekta albo faktura z KSeF obok faktury z MiSK) */
  other_numbers: string[]
  /** Faktury korygujące do głównej faktury (z KSeF po numerze faktury korygowanej i z MiSK) */
  corrections: string[]
  /** Pozostałe faktury przy protokole do podglądu (druga podpięta i korekty) */
  refs: { id: string; number: string | null; from_ksef: boolean; correction: boolean }[]
}

/** Faktura przy każdym protokole: z MiSK (sales_invoices) albo pobrana z KSeF. */
export async function protocolInvoices(
  rows: { id: string; company_id?: string; invoice_id?: string | null; ksef_invoice_id?: string | null }[],
): Promise<Map<string, ProtocolInvoiceInfo>> {
  const map = new Map<string, ProtocolInvoiceInfo>()
  const sales = await invoiceStatusFor(rows.map(r => r.invoice_id).filter((x): x is string => !!x))
  const kIds = rows.map(r => r.ksef_invoice_id).filter((x): x is string => !!x)
  const { data: ks, error: ksErr } = await rowsIn(kIds, part =>
    createServiceRoleClient()
      .from('ksef_imported_invoices')
      .select('id, invoice_number, ksef_number, gross_amount, currency, payment_status')
      .in('id', part),
  )
  if (ksErr) throw new Error(ksErr.message)
  const kmap = new Map((ks ?? []).map(k => [k.id as string, k]))
  for (const r of rows) {
    const k = r.ksef_invoice_id ? kmap.get(r.ksef_invoice_id) : undefined
    const sale = r.invoice_id ? sales.get(r.invoice_id) : undefined
    // Gdy są obie (faktura z KSeF + faktura/korekta w MiSK), główną jest ta z KSeF (pierwotna), druga obok
    if (k) {
      map.set(r.id, {
        id: r.ksef_invoice_id!,
        from_ksef: true,
        number: (k.invoice_number as string | null) ?? null,
        status: k.payment_status === 'paid' ? 'paid' : 'issued',
        gross_total: (k.gross_amount as number | null) ?? null,
        currency: (k.currency as string | null) ?? 'UAH',
        ksef_number: (k.ksef_number as string | null) ?? null,
        other_numbers: sale && sale.status !== 'cancelled' && sale.number ? [sale.number] : [],
        corrections: [],
        refs:
          sale && sale.status !== 'cancelled' && sale.number
            ? [{ id: r.invoice_id!, number: sale.number, from_ksef: false, correction: false }]
            : [],
      })
    } else if (sale) {
      map.set(r.id, { id: r.invoice_id!, from_ksef: false, ...sale, other_numbers: [], corrections: [], refs: [] })
    }
  }
  // Korekty do podpiętych faktur: w KSeF (NrFaKorygowanej w treści faktury) i w MiSK (corrected_number)
  const companyIds = [
    ...new Set(rows.map(r => (r as { company_id?: string }).company_id).filter((x): x is string => !!x)),
  ]
  const numbers = [
    ...new Set([...map.values()].map(i => i.number).filter((x): x is string => !!x && /^[\w/.-]+$/.test(x))),
  ]
  if (numbers.length && companyIds.length) {
    const supabase = createServiceRoleClient()
    const [{ data: kc }, { data: sc }] = await Promise.all([
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, xml_content')
        .in('company_id', companyIds)
        .eq('subject_type', 'Subject1')
        .or(numbers.map(n => `xml_content.ilike."*<NrFaKorygowanej>${n}</NrFaKorygowanej>*"`).join(','))
        .limit(100),
      supabase
        .from('sales_invoices')
        .select('id, number, corrected_number, status')
        .in('company_id', companyIds)
        .in('corrected_number', numbers)
        .neq('status', 'cancelled')
        .limit(100),
    ])
    // Korekta po numerze; gdy ta sama jest w MiSK i w KSeF – oryginał z MiSK
    const byOriginal = new Map<string, Map<string, { id: string; from_ksef: boolean }>>()
    const add = (orig: string | null | undefined, corr: string | null | undefined, id: string, fromKsef: boolean) => {
      if (!orig || !corr) return
      const m = byOriginal.get(orig) ?? new Map()
      if (!m.has(corr)) m.set(corr, { id, from_ksef: fromKsef })
      byOriginal.set(orig, m)
    }
    for (const c of sc ?? []) add(c.corrected_number as string | null, c.number as string | null, c.id as string, false)
    for (const c of kc ?? [])
      add(
        /<NrFaKorygowanej>([^<]*)</.exec(String(c.xml_content ?? ''))?.[1]?.trim(),
        c.invoice_number as string | null,
        c.id as string,
        true,
      )
    for (const info of map.values()) {
      const found = info.number ? byOriginal.get(info.number) : undefined
      const list = found ? [...found.keys()] : []
      info.corrections = list
      info.other_numbers = info.other_numbers.filter(n => !list.includes(n))
      // Faktura z MiSK przy protokole, która jest korektą – zostaje (oryginał z MiSK), bez drugiej kopii z KSeF
      const own = info.refs.map(x => ({ ...x, correction: !!x.number && list.includes(x.number) }))
      info.refs = [
        ...own,
        ...(found
          ? [...found.entries()]
              .filter(([number]) => !own.some(x => x.number === number))
              .map(([number, v]) => ({ id: v.id, number, from_ksef: v.from_ksef, correction: true }))
          : []),
      ]
    }
  }
  return map
}

/** Podpina fakturę do protokołu: protokół staje się zatwierdzony (z fakturą). */
export async function linkProtocolInvoice(
  p: Pick<SiteProtocol, 'id' | 'status' | 'approved_at'>,
  invoiceId: string,
  userId: string | null,
): Promise<string | null> {
  const now = new Date().toISOString()
  const { error } = await createServiceRoleClient()
    .from('site_protocols')
    .update({
      ...(invoiceId.startsWith(KSEF_PREFIX)
        ? { ksef_invoice_id: invoiceId.slice(KSEF_PREFIX.length) }
        : { invoice_id: invoiceId }),
      status: 'approved',
      approved_at: p.approved_at ?? now,
      ...(p.status !== 'approved' && userId ? { approved_by: userId } : {}),
      updated_at: now,
    })
    .eq('id', p.id)
  return error?.message ?? null
}

/**
 * Automatyczne podpięcie wystawionych wcześniej faktur: protokół bez faktury, ten sam NIP zleceniodawcy,
 * dokładnie ta sama kwota netto, faktura z okresu od 7 dni przed do 90 dni po dacie protokołu
 * i tylko jedna taka para (przy wątpliwościach nic się nie dzieje – zostaje „Podepnij fakturę”).
 */
export async function autoLinkProtocolInvoices(companyId: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: open } = await supabase
    .from('site_protocols')
    .select('id, company_id, status, approved_at, protocol_date, client_nip, client_name, net_total')
    .eq('company_id', companyId)
    .in('status', ['submitted', 'approved'])
    .is('invoice_id', null)
    .is('ksef_invoice_id', null)
    .gt('net_total', 0)
    .limit(200)
  const list = (open ?? []).filter(p => nipDigits(p.client_nip as string | null).length >= 8)
  if (!list.length) return 0
  const day = 86_400_000
  const pairs: { protocol: (typeof list)[number]; invoiceId: string }[] = []
  for (const p of list) {
    const cands = (await protocolInvoiceCandidates(p as unknown as SiteProtocol)).filter(c => {
      if (!c.same_net || !['issued', 'paid'].includes(c.status) || !c.issue_date) return false
      const diff = (Date.parse(c.issue_date) - Date.parse(p.protocol_date as string)) / day
      return diff >= -7 && diff <= 90
    })
    if (cands.length === 1) pairs.push({ protocol: p, invoiceId: cands[0].id })
  }
  let linked = 0
  for (const pair of pairs) {
    // Ta sama faktura pasuje do dwóch protokołów – zostawiamy to człowiekowi
    if (pairs.filter(x => x.invoiceId === pair.invoiceId).length > 1) continue
    if (!(await linkProtocolInvoice(pair.protocol as unknown as SiteProtocol, pair.invoiceId, null))) linked++
  }
  return linked
}

/**
 * Zleceniodawca z kartoteki kontrahentów po NIP – jedna nazwa i adres w protokołach
 * (AI czyta nazwę z dokumentu różnie, np. z cudzysłowem albo bez).
 */
export async function contractorByNip(
  companyId: string,
  nip: string | null | undefined,
): Promise<{ name: string; address: string | null } | null> {
  const digits = nipDigits(nip)
  if (!hasTaxIdLength(digits)) return null
  const { data } = await allRows(
    createServiceRoleClient()
      .from('invoice_contractors')
      .select('name, nip, address, postal_code, city')
      .eq('company_id', companyId),
  )
  const hit = (data ?? []).find(c => nipDigits(c.nip as string | null) === digits && c.name)
  if (!hit) {
    // Nie ma w kartotece: nazwa z ostatniej wystawionej faktury dla tego NIP
    const { data: inv } = await createServiceRoleClient()
      .from('sales_invoices')
      .select('buyer_name, buyer_address, buyer_postal_code, buyer_city')
      .eq('company_id', companyId)
      .eq('buyer_nip', digits)
      .eq('status', 'issued')
      .order('issue_date', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!inv?.buyer_name) return null
    const a = [inv.buyer_address, [inv.buyer_postal_code, inv.buyer_city].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', ')
    return { name: String(inv.buyer_name), address: a || null }
  }
  const addr = [hit.address, [hit.postal_code, hit.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return { name: String(hit.name), address: addr || null }
}
