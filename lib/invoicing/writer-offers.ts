import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { SessionUser } from '@/lib/session'
import { isTeamAdminRole } from '@/lib/team'
import { logAccessEvent } from '@/lib/access-history'
import { trySendEmail } from '@/lib/team-server'
import { cleanWriterDefaults } from './site-protocols'
import { applySoleWriter, writerClientNip } from './site-protocols-server'
import { WO_T } from './writer-offer-texts'
import { offerExpired } from './writer-offers-core'

/**
 * „Zostań protokolantem firmy” (migracja 244, tabela protocol_writer_offers).
 *
 * Odwrotność zaproszenia protokolanta: to zleceniodawca (firma A) prosi podwykonawcę (firma B), żeby osoba z A
 * została protokolantem w B. Link z prośbą otwiera właściciel/administrator B i jednym kliknięciem ją przyjmuje –
 * dopiero wtedy powstaje aktywny wiersz protocol_writers w firmie B (dane zleceniodawcy = firma A),
 * a w historii dostępów B zostaje wpis. Nikt nie dodaje się sam do cudzej firmy.
 */

export interface WriterOffer {
  id: string
  token: string | null
  from_company_id: string
  from_user_id: string
  writer_name: string
  writer_email: string | null
  defaults: Record<string, unknown>
  target_name: string | null
  target_nip: string | null
  target_email: string | null
  note: string | null
  status: 'pending' | 'accepted' | 'cancelled'
  company_id: string | null
  writer_id: string | null
  accepted_at: string | null
  created_at: string
  expires_at: string
}

export const newOfferToken = () => crypto.randomBytes(24).toString('base64url')
export { OFFER_PATH, offerExpired, suggestedCompany } from './writer-offers-core'

/** Dane zleceniodawcy wpisywane protokolantowi: z firmy A (nazwa, NIP, adres) + budowa i umowa z formularza. */
export async function clientDefaultsOf(
  companyId: string,
  extra: { site?: string | null; contract_number?: string | null },
): Promise<Record<string, string>> {
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('name, nip, address, street, postal_code, city')
    .eq('id', companyId)
    .maybeSingle()
  const c = (data ?? {}) as Record<string, string | null>
  const address =
    c.address?.trim() ||
    [c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(s => s && String(s).trim()).join(', ')
  return cleanWriterDefaults({
    client_name: c.name,
    client_nip: c.nip,
    client_address: address,
    site: extra.site,
    contract_number: extra.contract_number,
  })
}

export async function loadOfferByToken(token: string): Promise<(WriterOffer & { from_company_name: string }) | null> {
  if (!token || token.length < 20) return null
  const { data } = await createServiceRoleClient()
    .from('protocol_writer_offers')
    .select('*, companies:from_company_id!inner(name, deleted_at)')
    .eq('token', token)
    .is('companies.deleted_at', null)
    .maybeSingle()
  if (!data) return null
  const { companies, ...o } = data as unknown as WriterOffer & { companies: { name: string } }
  return { ...o, from_company_name: companies?.name ?? '' }
}

/** Firmy zalogowanej osoby, w których może przyjąć protokolanta (Właściciel / Administrator), bez firmy zleceniodawcy. */
export async function acceptableCompanies(
  userId: string,
  excludeCompanyId: string,
): Promise<{ id: string; name: string; nip: string | null; regon: string | null }[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('role, companies!inner(id, name, nip, regon, deleted_at, is_demo)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  const out = new Map<string, { id: string; name: string; nip: string | null; regon: string | null }>()
  for (const r of (data ?? []) as unknown as {
    role: string
    companies: { id: string; name: string; nip: string | null; regon: string | null; is_demo?: boolean | null }
  }[]) {
    if (!isTeamAdminRole(r.role) || r.companies.id === excludeCompanyId || r.companies.is_demo) continue
    out.set(r.companies.id, {
      id: r.companies.id,
      name: r.companies.name,
      nip: r.companies.nip,
      regon: r.companies.regon,
    })
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Przyjęcie prośby przez właściciela/administratora firmy B: osoba z prośby zostaje aktywnym protokolantem w B.
 * Gdy już nim jest (np. dawne zaproszenie) – dostaje dane zleceniodawcy z prośby, bez drugiego wiersza.
 */
export async function acceptOffer(
  offer: WriterOffer & { from_company_name: string },
  user: SessionUser,
  companyId: string | null,
): Promise<{ ok: true; companyName: string; writerId: string } | { error: string; status: number }> {
  if (offer.status !== 'pending') return { error: WO_T.notFound, status: 404 }
  if (offerExpired(offer)) return { error: WO_T.expired, status: 410 }
  if (!companyId) return { error: WO_T.pickCompany, status: 400 }
  if (companyId === offer.from_company_id) return { error: WO_T.sameCompany, status: 400 }
  if (user.id === offer.from_user_id) return { error: WO_T.selfWriter, status: 400 }
  const supabase = createServiceRoleClient()
  const { data: acc } = await supabase.from('users').select('is_demo').eq('id', user.id).maybeSingle()
  if ((acc as { is_demo?: boolean | null } | null)?.is_demo === true) return { error: WO_T.demo, status: 403 }
  const allowed = await acceptableCompanies(user.id, offer.from_company_id)
  const company = allowed.find(c => c.id === companyId)
  if (!company) return { error: WO_T.notAdmin, status: 403 }

  // Najpierw „rezerwacja” prośby (warunkowa zmiana statusu) – dwa kliknięcia naraz nie zrobią dwóch protokolantów
  const now = new Date().toISOString()
  const { data: claimed } = await supabase
    .from('protocol_writer_offers')
    .update({ status: 'accepted', company_id: companyId, accepted_by: user.id, accepted_at: now })
    .eq('id', offer.id)
    .eq('status', 'pending')
    .select('id')
  if (!claimed?.length) return { error: WO_T.notFound, status: 409 }

  // „Jedyny protokolant tego zleceniodawcy”, gdy w firmie B nikt inny nie ma tego NIP-u – dostaje też dawne protokoły
  const defaults = { ...(offer.defaults ?? {}) } as Record<string, unknown>
  const nip = writerClientNip(defaults)
  const { data: rows } = await supabase
    .from('protocol_writers')
    .select('id, user_id, defaults, status')
    .eq('company_id', companyId)
    .neq('status', 'revoked')
  const others = (rows ?? []).filter(w => w.user_id !== offer.from_user_id)
  if (nip && !others.some(w => writerClientNip(w.defaults) === nip)) defaults.sole_writer = '1'
  const clean = cleanWriterDefaults(defaults)

  const existing = (rows ?? []).find(w => w.user_id === offer.from_user_id)
  let writerId: string
  if (existing) {
    const { error } = await supabase
      .from('protocol_writers')
      .update({
        defaults: { ...((existing.defaults ?? {}) as Record<string, unknown>), ...clean },
        status: 'active',
        token: null,
        accepted_at: existing.status === 'active' ? undefined : now,
      })
      .eq('id', existing.id as string)
    if (error) return rollbackClaim(offer.id, error.message)
    writerId = existing.id as string
  } else {
    const { data, error } = await supabase
      .from('protocol_writers')
      .insert({
        company_id: companyId,
        user_id: offer.from_user_id,
        name: offer.writer_name,
        email: offer.writer_email,
        defaults: clean,
        status: 'active',
        created_by: user.id,
        accepted_at: now,
      })
      .select('id')
      .single()
    if (error) return rollbackClaim(offer.id, error.message)
    writerId = data.id as string
  }
  // Link jednorazowy: po przyjęciu token znika
  await supabase.from('protocol_writer_offers').update({ writer_id: writerId, token: null }).eq('id', offer.id)
  await applySoleWriter(writerId).catch(e => console.error('[writer-offer] jedyny protokolant:', (e as Error).message))
  await logAccessEvent({
    companyId,
    action: 'granted',
    actor: { id: user.id, name: user.name },
    target: { userId: offer.from_user_id, name: offer.writer_name, email: offer.writer_email },
    role: `${WO_T.accessRole} (${offer.from_company_name})`,
    details: {
      source: 'protocol_writer_offer',
      offer_id: offer.id,
      writer_id: writerId,
      client_company: offer.from_company_name,
    },
  })
  if (offer.writer_email) {
    const { appBaseUrl } = await import('./invoice-email')
    await trySendEmail([offer.writer_email], WO_T.acceptedSubject(company.name), WO_T.acceptedBody(company.name), {
      label: WO_T.acceptedButton,
      url: `${appBaseUrl()}/protokolant`,
    }).catch(() => false)
  }
  return { ok: true, companyName: company.name, writerId }
}

async function rollbackClaim(offerId: string, message: string): Promise<{ error: string; status: number }> {
  await createServiceRoleClient()
    .from('protocol_writer_offers')
    .update({ status: 'pending', company_id: null, accepted_by: null, accepted_at: null })
    .eq('id', offerId)
  return { error: message, status: 500 }
}
