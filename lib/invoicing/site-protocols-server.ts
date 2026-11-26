import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser, type SessionUser } from '@/lib/session'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { siteProtocolNumber, type SiteProtocol } from './site-protocols'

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
const fail = (status: number, error: string): Fail => ({ error: NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } }) })

/** Aktywne miejsca, w których zalogowana osoba jest protokolantem. */
export async function writerMemberships(userId: string): Promise<(WriterRow & { company_name: string })[]> {
  const { data } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, defaults, status, companies!inner(name, deleted_at)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('companies.deleted_at', null)
  return ((data ?? []) as unknown as (WriterRow & { companies: { name: string } })[]).map(({ companies, ...w }) => ({ ...w, company_name: companies?.name ?? '' }))
}

export async function isProtocolWriter(userId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient().from('protocol_writers').select('id').eq('user_id', userId).eq('status', 'active').limit(1)
  return !!data?.length
}

/** Zalogowany protokolant w danej firmie. */
export async function requireWriter(companyId: string | null | undefined): Promise<{ user: SessionUser; writer: WriterRow } | Fail> {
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
  return { user, writer: data as WriterRow }
}

export async function loadSiteProtocol(id: string): Promise<SiteProtocol | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createServiceRoleClient().from('site_protocols').select('*').eq('id', id).maybeSingle()
  if (!data) return null
  return { ...(data as SiteProtocol), net_total: Number(data.net_total ?? 0), items: (data.items ?? []) as SiteProtocol['items'] }
}

/** Protokół widziany przez protokolanta: tylko jego własny. 404 dla cudzych (bez zdradzania, że istnieją). */
export async function requireOwnProtocol(id: string): Promise<{ user: SessionUser; writer: WriterRow; protocol: SiteProtocol } | Fail> {
  const user = await getSessionUser()
  if (!user) return fail(401, 'Zaloguj się ponownie')
  const protocol = await loadSiteProtocol(id)
  if (!protocol || !protocol.writer_id) return fail(404, 'Nie znaleziono protokołu')
  const { data: w } = await createServiceRoleClient()
    .from('protocol_writers')
    .select('id, company_id, user_id, name, email, defaults, status')
    .eq('id', protocol.writer_id)
    .maybeSingle()
  if (!w || w.user_id !== user.id || w.status !== 'active' || w.company_id !== protocol.company_id) return fail(404, 'Nie znaleziono protokołu')
  return { user, writer: w as WriterRow, protocol }
}

/** Protokół widziany przez firmę: odczyt dla każdego, kto widzi faktury; zmiany wymagają uprawnienia do wystawiania faktur. */
export async function requireCompanyProtocol(id: string, write = false): Promise<{ userId: string; protocol: SiteProtocol } | Fail> {
  const protocol = await loadSiteProtocol(id)
  if (!protocol) return fail(404, 'Nie znaleziono protokołu')
  const g = await requireCompanyAccess(protocol.company_id, write ? { permission: 'invoices' } : { view: 'invoices' })
  if (g.error) return fail(g.error.status === 401 ? 401 : 404, g.error.status === 401 ? 'Zaloguj się ponownie' : 'Nie znaleziono protokołu')
  return { userId: g.access.user.id, protocol }
}

/** Nowy protokół z kolejnym numerem PR/n/rok. */
export async function insertSiteProtocol(row: Record<string, unknown> & { company_id: string; protocol_date: string }): Promise<{ id: string; number: string } | { error: string }> {
  const supabase = createServiceRoleClient()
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
      .insert({ ...row, number: siteProtocolNumber(seq, year), number_seq: seq, number_year: year })
      .select('id, number')
      .single()
    if (!error) return { id: data.id as string, number: data.number as string }
    if (!/duplicate key/i.test(error.message)) return { error: error.message }
  }
  return { error: 'Nie udało się nadać numeru protokołu, spróbuj ponownie' }
}

/** Dane firmy (wykonawcy) do podpowiedzi w nowym protokole. */
export async function companyBasics(companyId: string): Promise<{ name: string; nip: string | null }> {
  const { data } = await createServiceRoleClient().from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  return { name: (data?.name as string) ?? '', nip: (data?.nip as string | null) ?? null }
}

/** Stan faktury do protokołu (protokolant widzi tylko numer i to, czy jest wystawiona). */
export async function invoiceStatusFor(invoiceIds: string[]): Promise<Map<string, { number: string | null; status: string; gross_total: number | null; currency: string | null }>> {
  const map = new Map<string, { number: string | null; status: string; gross_total: number | null; currency: string | null }>()
  if (!invoiceIds.length) return map
  const { data } = await createServiceRoleClient().from('sales_invoices').select('id, number, status, gross_total, currency').in('id', invoiceIds)
  for (const r of data ?? []) map.set(r.id as string, { number: r.number as string | null, status: r.status as string, gross_total: r.gross_total as number | null, currency: r.currency as string | null })
  return map
}

/** Podpisany skan protokołu: krótkotrwały link do pobrania. */
export async function signedFileUrl(file: { path: string; name: string }, download: boolean): Promise<string | null> {
  const ascii = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^\w .()-]+/g, '_').trim() || 'protokol'
  const { data } = await createServiceRoleClient().storage.from(SIGNED_BUCKET).createSignedUrl(file.path, 120, download ? { download: ascii } : undefined)
  return data?.signedUrl ?? null
}

export const safeFileName = (name: string) =>
  name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-100) || 'protokol'
