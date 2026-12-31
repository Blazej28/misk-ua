import { apiError } from '@/lib/http/api-errors'
import { ksefEnvironment } from '@/lib/ksef/environment'
import { NextRequest, NextResponse } from 'next/server'
import { X509Certificate } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import {
  accountantIds,
  downloadCredentials,
  markCredentialUsed,
  sealSecret,
  userTokenCredentials,
  type StoredSecret,
} from '@/lib/ksef/credentials'
import { usedTokenValidTo } from '@/lib/ksef/client-connect'
import { createKsefClient, fromStored, type KsefCredential } from '@/lib/ksef/ksef-client'
import { accessSummary } from '@/lib/ksef/access-summary'
import { isDemoCompany } from '@/lib/demo/guard'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * Własne połączenia firmy z KSeF (lib/ksef/credentials.ts).
 * GET    ?companyId=…                          → „Kto ma jaki dostęp” (tabela + podsumowanie)
 * POST   { companyId, action: 'company_token', token }                       → token firmy (sprawdzony w KSeF)
 * POST   { companyId, action: 'accountant_cert', certPem, keyPem, password, consent } → certyfikat księgowej
 * POST   { companyId, action: 'user_token', token }                          → „Mój token KSeF” (każda osoba w firmie)
 * POST   { companyId, action: 'send_pass_revoke', id }                     → cofnięcie dawnej zgody na wysyłkę tokenem firmy
 *        ('settings' i 'send_pass' są wyłączone: od 4.12.2026 wysyłka zawsze tylko własnym tokenem)
 * POST   { companyId, action: 'check' }        → sprawdź w KSeF wszystkie zapisane dostępy tej firmy
 * DELETE ?companyId=…&id=…                     → usuń token firmy albo własny certyfikat
 */

async function load(companyId: string) {
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('id, name, nip').eq('id', companyId).maybeSingle()
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  return { supabase, company, nip }
}

function canManageToken(access: { isSuperAdmin: boolean; role: string | null; permissions: string[] }) {
  return (
    access.isSuperAdmin ||
    access.role === 'company_owner' ||
    access.role === 'company_admin' ||
    access.permissions.includes('ksef')
  )
}

function client(companyId: string, nip: string) {
  return createKsefClient({
    companyId,
    nip,
    environment: ksefEnvironment(),
    authMethod: 'certificate',
    canReceiveInvoices: true,
    canSendInvoices: true,
  })
}

function ksefMessage(e: unknown): string {
  const err = e as { noPermissions?: boolean; statusCode?: number; message?: string; response?: { data?: any } }
  if (err?.noPermissions || err?.statusCode === 415)
    return 'KSeF przyjął dane logowania, ale nie ma uprawnień do tej firmy (NIP).'
  const d = err?.response?.data
  const ex = d?.exception?.exceptionDetailList?.[0]
  return ex?.exceptionDescription || d?.title || err?.message || 'KSeF odrzucił logowanie'
}

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const { supabase } = await load(companyId!)
  const summary = await accessSummary(supabase, companyId!, {
    id: g.access.user.id,
    canManageToken: canManageToken(g.access),
  })
  return NextResponse.json({ success: true, ...summary }, { headers: NO_STORE })
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (await isDemoCompany(companyId!)) return jsonError(403, 'Firma demo nie łączy się z KSeF')
  const { supabase, company, nip } = await load(companyId!)
  if (!company || nip.length !== 10) return jsonError(400, 'Firma nie ma poprawnego NIP-u')
  const user = g.access.user

  if (body.action === 'check') {
    const all = [
      ...(await downloadCredentials(companyId!, supabase)),
      ...(await userTokenCredentials(companyId!, supabase)),
    ]
    const creds = all.filter((c, i) => all.findIndex(x => x.id === c.id) === i).map(fromStored)
    // certyfikat księgowej bez zgody też sprawdzamy, gdy to jej własny
    for (const c of creds) {
      try {
        await client(companyId!, nip).authenticateWith(nip, [c])
      } catch {
        /* wynik zapisany w company_checks */
      }
    }
    const summary = await accessSummary(supabase, companyId!, { id: user.id, canManageToken: canManageToken(g.access) })
    return NextResponse.json({ success: true, ...summary }, { headers: NO_STORE })
  }

  let secret: StoredSecret
  if (body.action === 'settings') {
    // Od 4.12.2026 wysyłka zawsze tylko własnym dostępem – ustawienia nie da się już wyłączyć
    return jsonError(400, 'Faktury do KSeF wysyła się zawsze własnym tokenem osoby – tego nie da się zmienić')
  }

  if (body.action === 'send_pass' || body.action === 'send_pass_revoke') {
    if (!canManageToken(g.access))
      return jsonError(403, 'Zgodę na wysyłkę tokenem firmy daje właściciel albo administrator firmy')
    const actorName = user.name ?? user.email ?? null
    if (body.action === 'send_pass_revoke') {
      const id = String(body.id ?? '')
      if (!id) return jsonError(400, 'Brak zgody do cofnięcia')
      await supabase
        .from('ksef_send_passes')
        .update({ revoked_at: new Date().toISOString(), revoked_by_name: actorName })
        .eq('id', id)
        .eq('company_id', companyId!)
        .is('revoked_at', null)
    } else {
      return jsonError(
        400,
        'Faktury do KSeF wysyła się tylko własnym tokenem – zgód na wysyłkę tokenem firmy już nie ma',
      )
    }
    const summary = await accessSummary(supabase, companyId!, { id: user.id, canManageToken: canManageToken(g.access) })
    return NextResponse.json({ success: true, ...summary }, { headers: NO_STORE })
  }

  let kind: 'company_token' | 'accountant_cert' | 'user_token'
  let validUntil: string | null = null
  if (body.action === 'company_token') {
    if (!canManageToken(g.access))
      return jsonError(403, 'Token firmy może dodać właściciel, administrator albo osoba z uprawnieniem KSeF')
    const token = String(body.token ?? '').trim()
    if (token.length < 20 || token.length > 1000 || /\s/.test(token))
      return jsonError(400, 'Wklej cały token KSeF (bez spacji)')
    secret = { type: 'token', token }
    kind = 'company_token'
  } else if (body.action === 'user_token') {
    // Własny token KSeF tylko z uprawnieniem KSeF w tej firmie (A-L11, przegląd 15.12)
    if (!g.access.isSuperAdmin && !g.access.permissions.includes('ksef'))
      return jsonError(403, 'Token KSeF dodaje osoba z uprawnieniem KSeF w tej firmie')
    const token = String(body.token ?? '').trim()
    if (token.length < 20 || token.length > 1000 || /\s/.test(token))
      return jsonError(400, 'Wklej cały token KSeF (bez spacji)')
    secret = { type: 'token', token }
    kind = 'user_token'
  } else if (body.action === 'accountant_cert') {
    if (!(await accountantIds(supabase, companyId!)).includes(String(user.id))) {
      return jsonError(403, 'Certyfikat księgowej wgrywa osoba z rolą Księgowa w tej firmie')
    }
    const certPem = String(body.certPem ?? '')
    const keyPem = String(body.keyPem ?? '')
    if (!/BEGIN CERTIFICATE/.test(certPem)) return jsonError(400, 'Wgraj plik certyfikatu KSeF (.crt / .pem)')
    if (!/PRIVATE KEY/.test(keyPem)) return jsonError(400, 'Wgraj plik klucza prywatnego (.key / .pem)')
    try {
      const x = new X509Certificate(certPem)
      validUntil = new Date(x.validTo).toISOString()
      if (Date.parse(validUntil) < Date.now())
        return jsonError(400, 'Ten certyfikat KSeF już wygasł – pobierz nowy w KSeF')
    } catch {
      return jsonError(400, 'Nie da się odczytać certyfikatu (oczekiwany plik PEM)')
    }
    secret = { type: 'certificate', certPem, keyPem, password: String(body.password ?? '') }
    kind = 'accountant_cert'
  } else {
    return apiError(400, 'unknown_operation')
  }

  // Sprawdzenie w KSeF w kontekście NIP tej firmy, zanim cokolwiek zapiszemy
  const cred: KsefCredential =
    secret.type === 'token'
      ? { kind, certPem: '', keyPem: '', password: '', token: secret.token }
      : { kind, certPem: secret.certPem, keyPem: secret.keyPem, password: secret.password }
  let r
  try {
    r = await client(companyId!, nip).authenticateWith(nip, [cred])
  } catch (e) {
    const msg = ksefMessage(e)
    const pass = /bad decrypt|passphrase|decrypt/i.test(String((e as Error)?.message))
      ? 'Złe hasło do klucza prywatnego'
      : msg
    return jsonError(
      422,
      kind === 'company_token' ? `KSeF nie przyjął tokena: ${pass}` : `KSeF nie przyjął certyfikatu: ${pass}`,
    )
  }

  // Ważność wklejonego tokena (KSeF podaje ją dla tokena użytego do logowania)
  if (secret.type === 'token') validUntil = await usedTokenValidTo(r.accessToken)

  const now = new Date().toISOString()
  // Nowy token firmy zastępuje poprzedni; nowy certyfikat księgowej zastępuje jej poprzedni
  const prev = supabase.from('ksef_credentials').update({ revoked_at: now }).eq('kind', kind).is('revoked_at', null)
  if (kind === 'company_token') await prev.eq('company_id', companyId!)
  else if (kind === 'user_token') await prev.eq('company_id', companyId!).eq('user_id', String(user.id))
  else await prev.eq('user_id', String(user.id))

  const { data: row, error } = await supabase
    .from('ksef_credentials')
    .insert({
      kind,
      company_id: kind === 'accountant_cert' ? null : companyId,
      user_id: String(user.id),
      user_name: user.name ?? user.email ?? null,
      nip: kind === 'accountant_cert' ? null : nip,
      encrypted: sealSecret(secret),
      can_read: r.canReceiveInvoices,
      can_write: r.canSendInvoices,
      valid_until: validUntil,
      consent_at: kind === 'accountant_cert' && body.consent === true ? now : null,
    })
    .select('id')
    .single()
  if (error || !row) return jsonError(500, 'Nie udało się zapisać połączenia')
  await markCredentialUsed(row.id, {
    companyId,
    read: r.canReceiveInvoices,
    write: r.canSendInvoices,
    permissions: r.permissions,
  })
  // Pobieranie od teraz bez starego tokenu z pamięci (mógł pochodzić z innego certyfikatu); token osoby pobierania nie zmienia
  if (kind !== 'user_token')
    await supabase
      .from('ksef_integrations')
      .update({ access_token: null, refresh_token: null, token_valid_until: null })
      .eq('company_id', companyId!)
  // Pobieranie jest wspólne dla firmy: token osoby z przeglądaniem faktur włącza pobieranie, gdy firma nie miała innego dostępu
  if (kind === 'user_token' && r.canReceiveInvoices) {
    const { data: integ } = await supabase
      .from('ksef_integrations')
      .select('connection_status, can_receive_invoices')
      .eq('company_id', companyId!)
      .maybeSingle()
    if (integ && (integ.connection_status !== 'connected' || !integ.can_receive_invoices)) {
      await supabase
        .from('ksef_integrations')
        .update({ connection_status: 'connected', can_receive_invoices: true, last_verified_at: now, last_error: null })
        .eq('company_id', companyId!)
    }
  }

  // Działające połączenie z KSeF tego NIP-u potwierdza właściciela firmy (lib/company-verify)
  await import('@/lib/company-verify/server').then(m => m.verifyCompanyNow(companyId!)).catch(() => null)
  const summary = await accessSummary(supabase, companyId!, { id: user.id, canManageToken: canManageToken(g.access) })
  return NextResponse.json(
    { success: true, read: r.canReceiveInvoices, write: r.canSendInvoices, ...summary },
    { headers: NO_STORE },
  )
}

export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const id = request.nextUrl.searchParams.get('id')
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (!id) return apiError(400, 'missing_id')
  const { supabase } = await load(companyId!)
  const { data: row } = await supabase
    .from('ksef_credentials')
    .select('id, kind, company_id, user_id')
    .eq('id', id)
    .is('revoked_at', null)
    .maybeSingle()
  if (!row) return jsonError(404, 'Nie znaleziono połączenia')
  const allowed =
    (row.kind === 'company_token' && row.company_id === companyId && canManageToken(g.access)) ||
    (row.kind === 'accountant_cert' && String(row.user_id) === String(g.access.user.id)) ||
    (row.kind === 'user_token' &&
      row.company_id === companyId &&
      (String(row.user_id) === String(g.access.user.id) || canManageToken(g.access)))
  if (!allowed) return jsonError(403, 'Nie możesz usunąć tego połączenia')
  await supabase.from('ksef_credentials').update({ revoked_at: new Date().toISOString() }).eq('id', id)
  if (row.kind !== 'user_token')
    await supabase
      .from('ksef_integrations')
      .update({ access_token: null, refresh_token: null, token_valid_until: null })
      .eq('company_id', companyId!)
  const summary = await accessSummary(supabase, companyId!, {
    id: g.access.user.id,
    canManageToken: canManageToken(g.access),
  })
  return NextResponse.json({ success: true, ...summary }, { headers: NO_STORE })
}
