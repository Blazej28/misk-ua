import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAll, allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { billingCompany } from '@/lib/billing/seller'
import {
  anonymizeLevelTwo,
  cleanNipDigits,
  commissionAmount,
  commissionBase,
  commissionStatusFor,
  commissionsByLevel,
  downlineCounts,
  COMPANY_LINK_ROLES,
  OWNER_ADMIN_ROLES,
  detectAbuse,
  normalizeCode,
  parseSettings,
  partnerPctFor,
  partnerTerms,
  partnerUntil,
  randomCode,
  round2,
  type ReferralSettings,
} from './core'
import { REF_TEXTS } from './texts'
import { exactILike } from '@/lib/team-server'
import { safeErrorText } from '@/lib/security/safe-error'
import { HOME_CURRENCY } from '@/lib/country'

/**
 * Program polecający – zapis i odczyt z bazy (tylko serwer, klucz service role).
 * Tabele: referral_codes, referrals, referral_commissions, referral_invoice_lines (migracje 221, 223).
 *
 * Link polecający (referral_codes) należy do osoby: link prywatny (company_id puste) albo osobny link
 * „jako firma” każdej osoby w firmie (company_id + user_id; migracja 225). Prowizja należy do linku:
 * linki firmy razem pomniejszają fakturę MiSK tej firmy, link prywatny zbiera saldo osoby.
 * Każdy widzi tylko polecenia swojego linku; Właściciel widzi dodatkowo, o ile firma płaci mniej.
 * Poziom 2 i 3 = link, który przyprowadził polecającego (i ten wyżej), liczone przy każdej synchronizacji.
 */

export const SETTINGS_KEY = 'referral_program'
export const REF_COOKIE = 'misk_pol'

type Db = ReturnType<typeof createServiceRoleClient>

export async function getReferralSettings(db: Db = createServiceRoleClient()): Promise<ReferralSettings> {
  const { data } = await db.from('system_settings').select('value').eq('key', SETTINGS_KEY).maybeSingle()
  return parseSettings(data?.value ?? null)
}

export async function saveReferralSettings(s: ReferralSettings): Promise<string | null> {
  const db = createServiceRoleClient()
  const { error } = await db
    .from('system_settings')
    .upsert(
      { key: SETTINGS_KEY, value: JSON.stringify(s), updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    )
  return error?.message ?? null
}

export interface CodeRow {
  id: string
  user_id: string | null
  company_id: string | null
  code: string
  credit_company_id: string | null
  l1_pct: number | null
  l2_pct: number | null
  l3_pct: number | null
  blocked: boolean
  note: string | null
  /** Stawka partnerska (migracja 278): procent poziomu 1 przez partner_months miesięcy od przyjścia firmy. */
  partner_pct?: number | null
  partner_months?: number | null
  partner_since?: string | null
}

interface ReferralRow {
  id: string
  code: string
  referrer_code_id: string | null
  level2_code_id: string | null
  level3_code_id: string | null
  referrer_user_id: string | null
  referred_user_id: string | null
  referred_company_id: string | null
  referred_nip: string | null
  referred_kind: 'company' | 'office'
  discount_pct: number
  status: 'active' | 'blocked'
  block_reason: string | null
  source: 'link' | 'admin'
  created_at: string
}

/** Stawka linku dla poziomu: indywidualna albo ogólna. */
export function pctFor(code: CodeRow | undefined, level: 1 | 2 | 3, s: ReferralSettings): number {
  const own = level === 1 ? code?.l1_pct : level === 2 ? code?.l2_pct : code?.l3_pct
  const general = level === 1 ? s.l1Pct : level === 2 ? s.l2Pct : s.l3Pct
  return own === null || own === undefined ? general : Number(own)
}

/** Firmy, w imieniu których osoba może polecać (każda rola poza księgową; bez usuniętych i demo). */
export async function linkCompanies(userId: string, db: Db = createServiceRoleClient()) {
  const { data: cu } = await db
    .from('company_users')
    .select('company_id')
    .eq('user_id', userId)
    .in('role', COMPANY_LINK_ROLES)
  const ids = [...new Set((cu ?? []).map(r => String(r.company_id)))]
  if (!ids.length) return [] as { id: string; name: string; nip: string | null }[]
  const { data } = await db.from('companies').select('id, name, nip, deleted_at, is_demo').in('id', ids)
  return (data ?? [])
    .filter(c => !c.deleted_at && !c.is_demo)
    .map(c => ({ id: String(c.id), name: String(c.name ?? ''), nip: (c.nip as string | null) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** „Polecam jako”: prywatnie albo jako firma, w której osoba pracuje (poza rolą księgowej). */
export async function referralIdentities(userId: string, userName: string, db: Db = createServiceRoleClient()) {
  const companies = await linkCompanies(userId, db)
  return [
    { key: 'private', label: userName || REF_TEXTS.asPrivate, companyId: null as string | null },
    ...companies.map(c => ({ key: c.id, label: c.name, companyId: c.id as string | null })),
  ]
}

/** Link prywatny osoby (companyId = null) albo link „jako firma” tej osoby; tworzy go przy pierwszym użyciu. */
export async function ensureCode(
  userId: string | null,
  companyId: string | null,
  db: Db = createServiceRoleClient(),
): Promise<CodeRow> {
  const find = async () => {
    let q = db.from('referral_codes').select('*')
    if (companyId) q = q.eq('company_id', companyId)
    else q = q.is('company_id', null)
    q = userId ? q.eq('user_id', userId) : q.is('user_id', null)
    const { data } = await q.order('created_at', { ascending: true }).limit(1)
    return ((data ?? [])[0] as CodeRow | undefined) ?? null
  }
  const existing = await find()
  if (existing) return existing
  if (!companyId && !userId) throw new Error('Brak osoby dla linku prywatnego')
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db
      .from('referral_codes')
      .insert({ user_id: userId, company_id: companyId, credit_company_id: companyId, code: randomCode() })
      .select('*')
      .single()
    if (data) return data as CodeRow
    // Ten sam kod u kogoś innego – losujemy jeszcze raz; równoległe utworzenie – czytamy istniejący
    const again = await find()
    if (again) return again
    if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message)
  }
  throw new Error('Nie udało się utworzyć linku polecającego')
}

/** Indeks do łańcucha poleceń: polecenia firm i osób oraz firmy, w których osoby są Właścicielem/Administratorem. */
async function chainIndex(db: Db) {
  // Całe tabele stronami: ucięta mapa kodów kasowała poziomy 2–3 łańcucha przy przeliczeniu (H-01)
  const [refsData, codesData] = await Promise.all([
    fetchAll((a, b) => db.from('referrals').select('*').eq('status', 'active').order('id').range(a, b)),
    fetchAll((a, b) => db.from('referral_codes').select('*').order('id').range(a, b)),
  ])
  const refs = (refsData ?? []) as ReferralRow[]
  const codes = new Map(((codesData ?? []) as CodeRow[]).map(c => [String(c.id), c]))
  const byCompany = new Map<string, ReferralRow>()
  const byUser = new Map<string, ReferralRow>()
  for (const r of refs) {
    if (r.referred_company_id) byCompany.set(String(r.referred_company_id), r)
    if (r.referred_user_id && !byUser.has(String(r.referred_user_id))) byUser.set(String(r.referred_user_id), r)
  }
  const privateUsers = [
    ...new Set([...codes.values()].filter(c => !c.company_id && c.user_id).map(c => String(c.user_id))),
  ]
  const memberships = new Map<string, { company_id: string; role: string }[]>()
  if (privateUsers.length) {
    const cu: { user_id: string; company_id: string; role: string }[] = []
    for (const part of chunks(privateUsers, 200)) {
      const { data, error } = await db.from('company_users').select('user_id, company_id, role').in('user_id', part)
      if (error) throw new Error(error.message)
      cu.push(...((data ?? []) as typeof cu))
    }
    for (const m of cu) {
      const list = memberships.get(String(m.user_id)) ?? []
      list.push({ company_id: String(m.company_id), role: String(m.role) })
      memberships.set(String(m.user_id), list)
    }
  }
  return { refs, codes, byCompany, byUser, memberships }
}

type ChainIndex = Awaited<ReturnType<typeof chainIndex>>

/**
 * Kto przyprowadził właściciela linku: dla linku firmy – polecenie tej firmy; dla linku prywatnego –
 * polecenie osoby, a gdy go nie ma – polecenie firmy, w której osoba pracuje (najpierw Właściciel/Administrator).
 */
function uplineCode(ix: ChainIndex, code: CodeRow): string | null {
  let ref: ReferralRow | undefined
  if (code.company_id) ref = ix.byCompany.get(String(code.company_id))
  else if (code.user_id) {
    ref = ix.byUser.get(String(code.user_id))
    if (!ref) {
      const ms = [...(ix.memberships.get(String(code.user_id)) ?? [])].sort(
        (a, b) => Number(!OWNER_ADMIN_ROLES.includes(a.role)) - Number(!OWNER_ADMIN_ROLES.includes(b.role)),
      )
      for (const m of ms) {
        ref = ix.byCompany.get(m.company_id)
        if (ref) break
      }
    }
  }
  return ref?.referrer_code_id ? String(ref.referrer_code_id) : null
}

/** Poziom 2 i 3 dla polecenia z danego linku (bez powtórzeń i pętli). */
function chainFor(ix: ChainIndex, referrerCodeId: string | null): { l2: string | null; l3: string | null } {
  if (!referrerCodeId) return { l2: null, l3: null }
  const c1 = ix.codes.get(referrerCodeId)
  const l2 = c1 ? uplineCode(ix, c1) : null
  if (!l2 || l2 === referrerCodeId) return { l2: null, l3: null }
  const c2 = ix.codes.get(l2)
  const l3 = c2 ? uplineCode(ix, c2) : null
  return { l2, l3: l3 && l3 !== l2 && l3 !== referrerCodeId ? l3 : null }
}

/** Osoby i NIP-y „po stronie” linku – do blokady samopolecenia. */
async function codeSide(db: Db, code: CodeRow) {
  if (code.company_id) {
    const [{ data: cu }, { data: comp }] = await Promise.all([
      db.from('company_users').select('user_id').eq('company_id', code.company_id),
      db.from('companies').select('nip').eq('id', code.company_id).maybeSingle(),
    ])
    return { users: (cu ?? []).map(r => String(r.user_id)), nips: [String(comp?.nip ?? '')].filter(Boolean) }
  }
  const uid = String(code.user_id ?? '')
  const { data: cu } = await db.from('company_users').select('company_id').eq('user_id', uid)
  const ids = [...new Set((cu ?? []).map(r => String(r.company_id)))]
  const { data: comps } = ids.length
    ? await db.from('companies').select('nip').in('id', ids)
    : { data: [] as { nip: string | null }[] }
  return { users: [uid], nips: (comps ?? []).map(c => String(c.nip ?? '')).filter(Boolean) }
}

/**
 * Zapis polecenia przy rejestracji z linku (/p/KOD). Polecenie jest na stałe; przy nadużyciu
 * (samopolecenie, NIP polecającego, NIP już polecony, zablokowany link) zapisujemy je jako zablokowane,
 * żeby superadmin widział próbę, ale prowizje się nie naliczają.
 */
export async function registerReferral(input: {
  code: unknown
  referredUserId: string
  referredCompanyId: string | null
  referredNip: string | null
  isOffice: boolean
}): Promise<{ id?: string; status?: string; error?: string }> {
  const codeText = normalizeCode(input.code)
  if (!codeText) return { error: 'bad_code' }
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  if (!settings.enabled) return { error: 'disabled' }
  const { data: codeRow } = await db.from('referral_codes').select('*').eq('code', codeText).maybeSingle()
  if (!codeRow) return { error: 'unknown_code' }
  const code = codeRow as CodeRow

  const nip = cleanNipDigits(input.referredNip) || null
  const [side, { data: sameNip }] = await Promise.all([
    codeSide(db, code),
    nip
      ? db.from('referrals').select('id').eq('referred_nip', nip).limit(1)
      : Promise.resolve({ data: [] as { id: string }[] }),
  ])
  const reason = detectAbuse({
    referrerUserId: side.users.includes(input.referredUserId) ? input.referredUserId : `code:${code.id}`,
    referredUserId: input.referredUserId,
    referredNip: nip,
    referrerNips: side.nips,
    alreadyReferredNip: (sameNip ?? []).length > 0,
    codeBlocked: code.blocked === true,
  })
  const chain = chainFor(await chainIndex(db), code.id)

  const { data, error } = await db
    .from('referrals')
    .insert({
      code: code.code,
      referrer_code_id: code.id,
      referrer_user_id: code.user_id,
      level2_code_id: chain.l2,
      level3_code_id: chain.l3,
      referred_user_id: input.referredUserId,
      referred_company_id: input.referredCompanyId,
      referred_nip: nip,
      referred_kind: input.isOffice ? 'office' : 'company',
      discount_pct: reason ? 0 : settings.discountPct,
      status: reason ? 'blocked' : 'active',
      block_reason: reason,
      source: 'link',
    })
    .select('id, status')
    .single()
  if (error) return { error: safeErrorText(error.message) }
  return { id: data.id as string, status: data.status as string }
}

/** Firma po NIP-ie (bez usuniętych i demo). */
async function companyByNip(db: Db, nipRaw: string) {
  const nip = cleanNipDigits(nipRaw)
  if (!nip) return null
  const { data } = await db.from('companies').select('id, name, nip, deleted_at, is_demo').eq('nip', nip)
  const c = (data ?? []).find(x => !x.deleted_at && !x.is_demo)
  return c ? { id: String(c.id), name: String(c.name ?? ''), nip } : null
}

/**
 * Superadmin: ręczne przypisanie polecenia (np. firma przyszła z polecenia przed startem programu).
 * Polecający: e-mail osoby (link prywatny) albo NIP firmy (link firmy). Polecona: NIP firmy.
 * Prowizje liczą się od faktur od daty startu programu.
 */
export async function adminAssignReferral(input: {
  referrer: string
  referredNip: string
}): Promise<{ id?: string; error?: string }> {
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  const target = await companyByNip(db, input.referredNip)
  if (!target) return { error: 'Nie znaleziono poleconej firmy o tym kodzie (ЄДРПОУ/РНОКПП)' }

  const ref = String(input.referrer ?? '').trim()
  let code: CodeRow
  if (ref.includes('@')) {
    const { data: u } = await db.from('users').select('id').ilike('email', exactILike(ref)).maybeSingle()
    if (!u) return { error: 'Nie znaleziono osoby o tym e-mailu' }
    code = await ensureCode(String(u.id), null, db)
  } else {
    const comp = await companyByNip(db, ref)
    if (!comp) return { error: 'Nie znaleziono firmy polecającej o tym kodzie (ЄДРПОУ/РНОКПП)' }
    if (comp.id === target.id) return { error: 'Firma nie może polecić samej siebie' }
    // Link firmy Właściciela (jak przy własnym poleceniu jako firma)
    const { data: own } = await db
      .from('company_users')
      .select('user_id, created_at')
      .eq('company_id', comp.id)
      .eq('role', 'company_owner')
      .order('created_at', { ascending: true })
      .limit(1)
    code = await ensureCode(own?.[0]?.user_id ? String(own[0].user_id) : null, comp.id, db)
  }

  const { data: existing } = await db.from('referrals').select('id').eq('referred_company_id', target.id).maybeSingle()
  if (existing) return { error: 'Ta firma ma już polecającego' }

  const { data: owners } = await db
    .from('company_users')
    .select('user_id')
    .eq('company_id', target.id)
    .eq('role', 'company_owner')
  const ownerId = owners?.[0]?.user_id ? String(owners[0].user_id) : null
  const { data: ownerUser } = ownerId
    ? await db.from('users').select('role').eq('id', ownerId).maybeSingle()
    : { data: null }
  const chain = chainFor(await chainIndex(db), code.id)

  const { data, error } = await db
    .from('referrals')
    .insert({
      code: code.code,
      referrer_code_id: code.id,
      referrer_user_id: code.user_id,
      level2_code_id: chain.l2,
      level3_code_id: chain.l3,
      referred_user_id: ownerId,
      referred_company_id: target.id,
      referred_nip: target.nip,
      referred_kind: ownerUser?.role === 'accountant_admin' ? 'office' : 'company',
      discount_pct: settings.discountPct,
      status: 'active',
      source: 'admin',
    })
    .select('id')
    .single()
  if (error) return { error: /unique|duplicate/i.test(error.message) ? 'Ta firma ma już polecającego' : error.message }
  return { id: String(data.id) }
}

/** Polecenia po firmie i po NIP-ie (do dopasowania faktur MiSK). */
function invoiceIndex(ix: ChainIndex, nips: Map<string, string>) {
  const byNip = new Map<string, ReferralRow>()
  for (const [companyId, r] of ix.byCompany) {
    const nip = nips.get(companyId)
    if (nip && !byNip.has(nip)) byNip.set(nip, r)
  }
  for (const r of ix.refs) {
    const nip = cleanNipDigits(r.referred_nip)
    if (nip && !byNip.has(nip)) byNip.set(nip, r)
  }
  return byNip
}

/**
 * Naliczanie prowizji: przegląda faktury MiSK (firma rozliczeniowa) wystawione od daty startu,
 * dopasowuje nabywcę do poleconej firmy (harmonogram faktury cyklicznej albo NIP nabywcy)
 * i zapisuje prowizje poziomu 1–3, gdy faktura jest opłacona. Faktura anulowana albo znów
 * nieopłacona cofa prowizję (status 'reversed'). Można uruchamiać wielokrotnie.
 */
export async function syncReferralCommissions(
  deadline = Date.now() + 20_000,
): Promise<{ added: number; changed: number; error?: string }> {
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  const seller = await billingCompany()
  if (!seller) return { added: 0, changed: 0, error: 'Brak firmy wystawiającej faktury MiSK' }
  const ix = await chainIndex(db)
  if (!ix.refs.length) return { added: 0, changed: 0 }

  // Łańcuch liczony na nowo (np. superadmin przypisał polecenie firmie, która już kogoś poleciła)
  for (const r of ix.refs) {
    const ch = chainFor(ix, r.referrer_code_id)
    if ((r.level2_code_id ?? null) !== ch.l2 || (r.level3_code_id ?? null) !== ch.l3) {
      await db
        .from('referrals')
        .update({ level2_code_id: ch.l2, level3_code_id: ch.l3, updated_at: new Date().toISOString() })
        .eq('id', r.id)
      r.level2_code_id = ch.l2
      r.level3_code_id = ch.l3
    }
  }

  const companyIds = [...ix.byCompany.keys()]
  const comps: { id: string; nip: string | null }[] = []
  for (const part of chunks(companyIds, 200)) {
    const { data, error } = await db.from('companies').select('id, nip').in('id', part)
    if (error) throw new Error(error.message)
    comps.push(...((data ?? []) as typeof comps))
  }
  const byNip = invoiceIndex(ix, new Map((comps ?? []).map(c => [String(c.id), cleanNipDigits(c.nip)])))

  const { data: schedules } = await allRows(
    db.from('recurring_invoices').select('id, buyer_company_id, usage_company_id').eq('company_id', seller.id),
  )
  const scheduleCompany = new Map(
    (schedules ?? []).map(s => [String(s.id), String(s.buyer_company_id ?? s.usage_company_id ?? '')]),
  )

  let added = 0
  let changed = 0
  for (let from = 0; Date.now() < deadline; from += 500) {
    const { data: invoices, error } = await db
      .from('sales_invoices')
      .select('id, buyer_nip, recurring_id, net_total, currency, payment_status, status, issue_date, kind')
      .eq('company_id', seller.id)
      .eq('kind', 'VAT')
      .neq('status', 'draft')
      .gte('issue_date', settings.startDate)
      .order('issue_date', { ascending: true })
      .order('id')
      .range(from, from + 499)
    if (error) return { added, changed, error: safeErrorText(error.message) }
    if (!invoices?.length) break

    const matched = invoices
      .map(inv => {
        const cid = inv.recurring_id ? scheduleCompany.get(String(inv.recurring_id)) : ''
        const ref = (cid && ix.byCompany.get(cid)) || byNip.get(cleanNipDigits(inv.buyer_nip))
        if (!ref) return null
        // Polecenie z linku liczy się od dnia rejestracji; przypisane przez superadmina – od startu programu
        const since = ref.source === 'admin' ? settings.startDate : String(ref.created_at).slice(0, 10)
        return String(inv.issue_date) >= since ? { inv, ref } : null
      })
      .filter((m): m is NonNullable<typeof m> => !!m)
    if (matched.length) {
      const ids = matched.map(m => String(m.inv.id))
      const [{ data: lines }, { data: existing }] = await Promise.all([
        rowsIn(ids, part => db.from('referral_invoice_lines').select('invoice_id, amount_net').in('invoice_id', part), {
          key: ['invoice_id', 'kind'],
        }),
        rowsIn(ids, part =>
          db.from('referral_commissions').select('id, source_invoice_id, level, status').in('source_invoice_id', part),
        ),
      ])
      const deducted = new Map<string, number>()
      for (const l of lines ?? [])
        deducted.set(String(l.invoice_id), (deducted.get(String(l.invoice_id)) ?? 0) + Number(l.amount_net))
      const have = new Map((existing ?? []).map(e => [`${e.source_invoice_id}:${e.level}`, e]))

      const inserts: Record<string, unknown>[] = []
      for (const { inv, ref } of matched) {
        const ded = deducted.get(String(inv.id)) ?? 0
        // Podstawa = cena przed odliczeniami z programu; faktura wyzerowana prowizjami liczy się jak opłacona
        const status = commissionStatusFor(inv, ded > 0 && Number(inv.net_total) <= 0)
        if (!status) continue
        const base = commissionBase(Number(inv.net_total), ded)
        const levels: { level: 1 | 2 | 3; codeId: string | null }[] = [
          { level: 1, codeId: ref.referrer_code_id },
          { level: 2, codeId: ref.level2_code_id },
          { level: 3, codeId: ref.level3_code_id },
        ]
        for (const l of levels) {
          const code = l.codeId ? ix.codes.get(String(l.codeId)) : undefined
          if (!code || code.blocked) continue
          const prev = have.get(`${inv.id}:${l.level}`)
          if (prev) {
            if (prev.status !== status) {
              await db
                .from('referral_commissions')
                .update({ status, updated_at: new Date().toISOString() })
                .eq('id', prev.id)
              changed++
            }
            continue
          }
          // Stawka partnerska (np. 25% przez 24 mies.) dla firm z linku partnera, potem zwykła stawka
          const pct =
            partnerPctFor(partnerTerms(code), l.level, String(ref.created_at).slice(0, 10), String(inv.issue_date)) ??
            pctFor(code, l.level, settings)
          if (status !== 'accrued' || pct <= 0 || base <= 0) continue
          inserts.push({
            referral_id: ref.id,
            beneficiary_code_id: code.id,
            beneficiary_user_id: code.company_id ? null : code.user_id,
            level: l.level,
            source_invoice_id: inv.id,
            source_month: String(inv.issue_date).slice(0, 7),
            base_net: base,
            pct,
            amount: commissionAmount(base, pct),
            currency: String(inv.currency ?? HOME_CURRENCY),
            status: 'accrued',
          })
        }
      }
      if (inserts.length) {
        const { error: insErr } = await db
          .from('referral_commissions')
          .upsert(inserts, { onConflict: 'source_invoice_id,level', ignoreDuplicates: true })
        if (insErr) return { added, changed, error: safeErrorText(insErr.message) }
        added += inserts.length
      }
    }
    if (invoices.length < 500) break
  }
  return { added, changed }
}

/** Saldo linku: naliczone prowizje minus odliczenia na nieanulowanych fakturach MiSK. */
export async function balancesFor(codeIds: string[], db: Db = createServiceRoleClient()) {
  const out = new Map<string, { earned: number; used: number; balance: number }>()
  const ids = [...new Set(codeIds)].filter(Boolean)
  for (const id of ids) out.set(id, { earned: 0, used: 0, balance: 0 })
  if (!ids.length) return out
  const [{ data: com }, { data: lines }] = await Promise.all([
    rowsIn(ids, part =>
      db
        .from('referral_commissions')
        .select('beneficiary_code_id, amount')
        .eq('status', 'accrued')
        .in('beneficiary_code_id', part),
    ),
    rowsIn(
      ids,
      part =>
        db
          .from('referral_invoice_lines')
          .select('code_id, amount_net, invoice:sales_invoices(status)')
          .eq('kind', 'credit')
          .in('code_id', part),
      { key: ['invoice_id', 'kind'] },
    ),
  ])
  for (const c of com ?? []) {
    const b = out.get(String(c.beneficiary_code_id))
    if (b) b.earned += Number(c.amount)
  }
  for (const l of lines ?? []) {
    const inv = (Array.isArray(l.invoice) ? l.invoice[0] : l.invoice) as { status?: string } | null
    if (inv?.status === 'cancelled') continue
    const b = out.get(String(l.code_id))
    if (b) b.used += Number(l.amount_net)
  }
  for (const b of out.values()) {
    b.earned = round2(b.earned)
    b.used = round2(b.used)
    b.balance = round2(b.earned - b.used)
  }
  return out
}

/**
 * Saldo firmy z linków „jako firma” wszystkich osób: naliczone prowizje (linki niezablokowane) minus odliczenia
 * na nieanulowanych fakturach MiSK tej firmy. codeId = najstarszy link firmy (na nim zapisujemy odliczenie).
 */
export async function companyCredit(companyId: string, db: Db = createServiceRoleClient()) {
  const { data: codes } = await db
    .from('referral_codes')
    .select('id, blocked, created_at')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true })
  const all = (codes ?? []).map(c => String(c.id))
  if (!all.length) return null
  const active = (codes ?? []).filter(c => c.blocked !== true).map(c => String(c.id))
  const [{ data: com }, { data: lines }] = await Promise.all([
    active.length
      ? rowsIn(active, part =>
          db.from('referral_commissions').select('amount').eq('status', 'accrued').in('beneficiary_code_id', part),
        )
      : Promise.resolve({ data: [] as { amount: number }[] }),
    rowsIn(
      all,
      part =>
        db
          .from('referral_invoice_lines')
          .select('amount_net, invoice:sales_invoices(status)')
          .eq('kind', 'credit')
          .in('code_id', part),
      { key: ['invoice_id', 'kind'] },
    ),
  ])
  const earned = round2((com ?? []).reduce((a, c) => a + Number(c.amount), 0))
  let used = 0
  for (const l of lines ?? []) {
    const inv = (Array.isArray(l.invoice) ? l.invoice[0] : l.invoice) as { status?: string } | null
    if (inv?.status !== 'cancelled') used += Number(l.amount_net)
  }
  used = round2(used)
  return { codeId: all[0], earned, used, balance: round2(earned - used) }
}

/**
 * Co odjąć na fakturze MiSK dla firmy-nabywcy: rabat (gdy firma przyszła z polecenia i rabat jest ustawiony)
 * i saldo prowizji linku tej firmy. Saldo linku prywatnego nie pomniejsza faktur firm.
 * null = faktura nie jest fakturą MiSK albo nie ma czego odliczyć.
 */
export async function referralDeductionsFor(sellerCompanyId: string, buyerCompanyId: string | null) {
  if (!buyerCompanyId) return null
  const seller = await billingCompany()
  if (!seller || String(seller.id) !== String(sellerCompanyId)) return null
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  if (!settings.enabled) return null
  const [{ data: ref }, cc] = await Promise.all([
    db
      .from('referrals')
      .select('discount_pct')
      .eq('referred_company_id', buyerCompanyId)
      .eq('status', 'active')
      .maybeSingle(),
    companyCredit(String(buyerCompanyId), db),
  ])
  const credit = cc && cc.balance > 0 ? { codeId: cc.codeId, balance: cc.balance } : null
  const discountPct = ref ? Number(ref.discount_pct) || 0 : 0
  if (!discountPct && !credit) return null
  return { discountPct, credit }
}

export async function recordInvoiceLines(
  invoiceId: string,
  lines: { kind: 'discount' | 'credit'; codeId: string | null; amountNet: number; currency: string }[],
) {
  const rows = lines
    .filter(l => l.amountNet > 0)
    .map(l => ({
      invoice_id: invoiceId,
      kind: l.kind,
      code_id: l.codeId,
      amount_net: round2(l.amountNet),
      currency: l.currency,
    }))
  if (!rows.length) return
  const { error } = await createServiceRoleClient()
    .from('referral_invoice_lines')
    .upsert(rows, { onConflict: 'invoice_id,kind' })
  if (error) console.error('[referral] odliczenia na fakturze:', error.message)
}

/**
 * Zakładka „Program polecający” dla wybranej tożsamości (companyId = null → prywatnie).
 * Poziom 1 z nazwami, poziom 2 i 3 tylko rodzaj i kwota (ochrona danych). Uprawnienie do firmy sprawdza API.
 */
export async function referralSummary(userId: string, companyId: string | null) {
  const db = createServiceRoleClient()
  const [settings, code, ownerRow] = await Promise.all([
    getReferralSettings(db),
    ensureCode(userId, companyId, db),
    companyId
      ? db
          .from('company_users')
          .select('role')
          .eq('company_id', companyId)
          .eq('user_id', userId)
          .eq('role', 'company_owner')
          .limit(1)
      : Promise.resolve({ data: [] as { role: string }[] }),
  ])
  // Właściciel widzi tylko, o ile firma płaci mniej (suma linków firmy), bez poleceń innych osób
  const company = companyId && (ownerRow.data ?? []).length ? await companyCredit(companyId, db) : null
  const [{ data: l1 }, { data: l2 }, { data: l3 }, { data: com }, { data: used }, balances] = await Promise.all([
    db
      .from('referrals')
      .select('id, referred_user_id, referred_company_id, referred_kind, status, created_at')
      .eq('referrer_code_id', code.id)
      .order('created_at', { ascending: false }),
    db.from('referrals').select('id, referred_kind').eq('level2_code_id', code.id).eq('status', 'active'),
    db.from('referrals').select('id, referred_kind').eq('level3_code_id', code.id).eq('status', 'active'),
    db
      .from('referral_commissions')
      .select('referral_id, level, amount, source_month, currency')
      .eq('beneficiary_code_id', code.id)
      .eq('status', 'accrued'),
    // Odliczenia linków firmy są wspólne dla firmy – w historii osoby pokazujemy je tylko przy linku prywatnym
    code.company_id
      ? Promise.resolve({ data: [] as { amount_net: number; created_at: string; invoice: unknown }[] })
      : db
          .from('referral_invoice_lines')
          .select('amount_net, created_at, invoice:sales_invoices(status)')
          .eq('kind', 'credit')
          .eq('code_id', code.id),
    balancesFor([code.id], db),
  ])

  const companyIds = (l1 ?? []).map(r => r.referred_company_id).filter(Boolean) as string[]
  const userIds = (l1 ?? []).map(r => r.referred_user_id).filter(Boolean) as string[]
  const [{ data: comps }, { data: users }] = await Promise.all([
    companyIds.length
      ? db.from('companies').select('id, name').in('id', companyIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    userIds.length
      ? db.from('users').select('id, name').in('id', userIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ])
  const compName = new Map((comps ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const userName = new Map((users ?? []).map(u => [String(u.id), String(u.name ?? '')]))

  const lastMonth = (com ?? []).reduce((m, c) => (String(c.source_month) > m ? String(c.source_month) : m), '')
  const byRef = new Map<string, { total: number; last: number }>()
  const months = new Map<string, { l1: number; l2: number; l3: number; used: number }>()
  const month = (k: string) => {
    if (!months.has(k)) months.set(k, { l1: 0, l2: 0, l3: 0, used: 0 })
    return months.get(k)!
  }
  for (const c of com ?? []) {
    const k = String(c.referral_id)
    const e = byRef.get(k) ?? { total: 0, last: 0 }
    e.total += Number(c.amount)
    if (String(c.source_month) === lastMonth) e.last += Number(c.amount)
    byRef.set(k, e)
    const m = month(String(c.source_month))
    const lv = Number(c.level)
    if (lv === 1) m.l1 += Number(c.amount)
    else if (lv === 2) m.l2 += Number(c.amount)
    else m.l3 += Number(c.amount)
  }
  for (const u of used ?? []) {
    const inv = (Array.isArray(u.invoice) ? u.invoice[0] : u.invoice) as { status?: string } | null
    if (inv?.status === 'cancelled') continue
    month(String(u.created_at).slice(0, 7)).used += Number(u.amount_net)
  }

  const partner = partnerTerms(code)
  const level1 = (l1 ?? []).map(r => ({
    partnerUntil: partnerUntil(partner, String(r.created_at).slice(0, 10)),
    name: compName.get(String(r.referred_company_id)) || userName.get(String(r.referred_user_id)) || '—',
    kind: r.referred_kind === 'office' ? 'office' : 'company',
    since: String(r.created_at).slice(0, 10),
    status: r.status === 'blocked' ? 'blocked' : 'active',
    amount: round2(byRef.get(String(r.id))?.total ?? 0),
    lastMonth: round2(byRef.get(String(r.id))?.last ?? 0),
  }))
  // Poziom 2 i 3: bez identyfikatorów, nazw, dat i bez wskazania, kto kogo przyprowadził
  const anon = (rows: { id: string; referred_kind: string }[] | null) =>
    anonymizeLevelTwo(
      (rows ?? []).map(r => ({ kind: String(r.referred_kind), amount: byRef.get(String(r.id))?.total ?? 0 })),
    )

  return {
    settings: {
      enabled: settings.enabled,
      l1Pct: pctFor(code, 1, settings),
      l2Pct: pctFor(code, 2, settings),
      l3Pct: pctFor(code, 3, settings),
      discountPct: settings.discountPct,
    },
    partner: partner ? { pct: partner.pct, months: partner.months, since: partner.since } : null,
    code: code.code,
    blocked: code.blocked,
    isCompany: !!code.company_id,
    // Link firmy: odliczenia idą od faktury firmy (wspólnie dla wszystkich osób), więc osoba widzi tylko swoje naliczenia
    balance: code.company_id
      ? { earned: balances.get(code.id)?.earned ?? 0, used: 0, balance: 0 }
      : (balances.get(code.id) ?? { earned: 0, used: 0, balance: 0 }),
    companyCredit: company ? { earned: company.earned, used: company.used, balance: company.balance } : null,
    currency: String(com?.[0]?.currency ?? ''),
    level1,
    level2: anon(l2),
    level3: anon(l3),
    months: [...months.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, v]) => ({ month: m, l1: round2(v.l1), l2: round2(v.l2), l3: round2(v.l3), used: round2(v.used) })),
  }
}

/** Panel superadmina: linki (osoby i firmy), polecenia z łańcuchem, salda. */
export async function referralAdminOverview() {
  const db = createServiceRoleClient()
  // Całe tabele stronami (PostgREST oddaje najwyżej 1000 wierszy naraz)
  const [settings, codes, refs, com] = await Promise.all([
    getReferralSettings(db),
    fetchAll((a, b) =>
      db.from('referral_codes').select('*').order('created_at', { ascending: false }).order('id').range(a, b),
    ),
    fetchAll((a, b) =>
      db.from('referrals').select('*').order('created_at', { ascending: false }).order('id').range(a, b),
    ),
    fetchAll((a, b) =>
      db
        .from('referral_commissions')
        .select('referral_id, beneficiary_code_id, level, amount, status')
        .order('id')
        .range(a, b),
    ),
  ])
  const codeRows = (codes ?? []) as CodeRow[]
  const refRows = (refs ?? []) as ReferralRow[]
  const userIds = new Set<string>()
  const companyIds = new Set<string>()
  for (const c of codeRows) {
    if (c.user_id) userIds.add(String(c.user_id))
    if (c.company_id) companyIds.add(String(c.company_id))
  }
  for (const r of refRows) {
    if (r.referred_user_id) userIds.add(String(r.referred_user_id))
    if (r.referred_company_id) companyIds.add(String(r.referred_company_id))
  }
  const [{ data: users }, { data: comps }, balances] = await Promise.all([
    userIds.size
      ? db
          .from('users')
          .select('id, name, email')
          .in('id', [...userIds])
      : Promise.resolve({ data: [] as { id: string; name: string; email: string }[] }),
    companyIds.size
      ? db
          .from('companies')
          .select('id, name, nip')
          .in('id', [...companyIds])
      : Promise.resolve({ data: [] as { id: string; name: string; nip: string }[] }),
    balancesFor(
      codeRows.map(c => c.id),
      db,
    ),
  ])
  const u = new Map((users ?? []).map(x => [String(x.id), { name: x.name as string, email: x.email as string }]))
  const c = new Map((comps ?? []).map(x => [String(x.id), { name: x.name as string, nip: x.nip as string | null }]))
  const codeById = new Map(codeRows.map(x => [x.id, x]))
  // Linki firmy: odliczenia są wspólne dla firmy – pokazujemy saldo firmy przy każdym jej linku
  const companyBal = new Map<string, { used: number; balance: number }>()
  for (const cid of new Set(codeRows.filter(x => x.company_id).map(x => String(x.company_id)))) {
    const cc = await companyCredit(cid, db)
    if (cc) companyBal.set(cid, { used: cc.used, balance: cc.balance })
  }
  const ownerOf = (codeId: string | null) => {
    const code = codeId ? codeById.get(String(codeId)) : undefined
    if (!code) return null
    if (code.company_id) {
      const comp = c.get(String(code.company_id))
      const person = code.user_id ? u.get(String(code.user_id)) : undefined
      return {
        kind: 'company' as const,
        name: comp?.name ?? '—',
        detail: [comp?.nip, person?.name].filter(Boolean).join(' · ') || null,
      }
    }
    const person = code.user_id ? u.get(String(code.user_id)) : undefined
    return { kind: 'private' as const, name: person?.name ?? '—', detail: person?.email ?? null }
  }

  const perRef = new Map<string, { l1: number; l2: number; l3: number }>()
  for (const x of com ?? []) {
    if (x.status !== 'accrued') continue
    const e = perRef.get(String(x.referral_id)) ?? { l1: 0, l2: 0, l3: 0 }
    const lv = Number(x.level)
    if (lv === 1) e.l1 += Number(x.amount)
    else if (lv === 2) e.l2 += Number(x.amount)
    else e.l3 += Number(x.amount)
    perRef.set(String(x.referral_id), e)
  }
  const refCount = new Map<string, number>()
  for (const r of refRows)
    if (r.referrer_code_id)
      refCount.set(String(r.referrer_code_id), (refCount.get(String(r.referrer_code_id)) ?? 0) + 1)
  const downline = downlineCounts(refRows)
  const earnedByLevel = commissionsByLevel(
    (com ?? []) as { beneficiary_code_id: string | null; level: number; amount: number; status: string }[],
  )

  // Podsumowanie całego programu (odliczenia z wierszy faktur linków – bez podwójnego liczenia salda firmy)
  const activeRefs = refRows.filter(r => r.status === 'active')
  const summary = {
    referrers: [...downline.values()].filter(d => d.l1 > 0).length,
    referredCompanies: activeRefs.filter(r => r.referred_company_id).length,
    referredPeople: new Set(activeRefs.map(r => r.referred_user_id).filter(Boolean)).size,
    withLevel2: activeRefs.filter(r => r.level2_code_id).length,
    blocked: refRows.length - activeRefs.length,
    earned: { l1: 0, l2: 0, l3: 0 },
    used: 0,
    balance: 0,
    currency: HOME_CURRENCY,
  }
  for (const e of earnedByLevel.values()) {
    summary.earned.l1 = round2(summary.earned.l1 + e.l1)
    summary.earned.l2 = round2(summary.earned.l2 + e.l2)
    summary.earned.l3 = round2(summary.earned.l3 + e.l3)
  }
  for (const b of balances.values()) summary.used = round2(summary.used + b.used)
  summary.balance = round2(summary.earned.l1 + summary.earned.l2 + summary.earned.l3 - summary.used)

  return {
    settings,
    summary,
    codes: codeRows.map(x => ({
      id: x.id,
      owner: ownerOf(x.id),
      code: x.code,
      l1Pct: x.l1_pct === null ? null : Number(x.l1_pct),
      l2Pct: x.l2_pct === null ? null : Number(x.l2_pct),
      l3Pct: x.l3_pct === null || x.l3_pct === undefined ? null : Number(x.l3_pct),
      blocked: x.blocked === true,
      note: x.note ?? null,
      partnerPct: x.partner_pct === null || x.partner_pct === undefined ? null : Number(x.partner_pct),
      partnerMonths: x.partner_months === null || x.partner_months === undefined ? null : Number(x.partner_months),
      partnerSince: x.partner_since ? String(x.partner_since).slice(0, 10) : null,
      referrals: refCount.get(x.id) ?? 0,
      downline: downline.get(String(x.id)) ?? { l1: 0, l1Companies: 0, l1People: 0, l2: 0, l3: 0, total: 0 },
      earnedByLevel: earnedByLevel.get(String(x.id)) ?? { l1: 0, l2: 0, l3: 0 },
      ...(balances.get(x.id) ?? { earned: 0, used: 0, balance: 0 }),
      ...(x.company_id ? (companyBal.get(String(x.company_id)) ?? {}) : {}),
    })),
    referrals: refRows.map(r => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      source: r.source === 'admin' ? 'admin' : 'link',
      referrer: ownerOf(r.referrer_code_id),
      codeIds: [r.referrer_code_id, r.level2_code_id, r.level3_code_id].filter(Boolean).map(String),
      level2: ownerOf(r.level2_code_id),
      level3: ownerOf(r.level3_code_id),
      referredUser: r.referred_user_id ? (u.get(String(r.referred_user_id)) ?? null) : null,
      referredCompany: r.referred_company_id ? (c.get(String(r.referred_company_id)) ?? null) : null,
      nip: r.referred_nip ?? null,
      kind: r.referred_kind,
      discountPct: Number(r.discount_pct),
      status: r.status,
      blockReason: r.block_reason ?? null,
      l1: round2(perRef.get(String(r.id))?.l1 ?? 0),
      l2: round2(perRef.get(String(r.id))?.l2 ?? 0),
      l3: round2(perRef.get(String(r.id))?.l3 ?? 0),
    })),
  }
}

export async function adminUpdateCode(
  codeId: string,
  patch: {
    l1Pct?: number | null
    l2Pct?: number | null
    l3Pct?: number | null
    blocked?: boolean
    note?: string | null
    partner?: { pct: number; months: number; since?: string | null } | null
  },
) {
  const db = createServiceRoleClient()
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.partner !== undefined) {
    if (patch.partner === null) Object.assign(row, { partner_pct: null, partner_months: null, partner_since: null })
    else {
      // Data startu stawki partnerskiej ustawia się przy pierwszym włączeniu; zmiana procentu jej nie przesuwa
      const { data: cur } = await db.from('referral_codes').select('partner_since').eq('id', codeId).maybeSingle()
      Object.assign(row, {
        partner_pct: patch.partner.pct,
        partner_months: patch.partner.months,
        partner_since: patch.partner.since || cur?.partner_since || new Date().toISOString().slice(0, 10),
      })
    }
  }
  if (patch.l1Pct !== undefined) row.l1_pct = patch.l1Pct
  if (patch.l2Pct !== undefined) row.l2_pct = patch.l2Pct
  if (patch.l3Pct !== undefined) row.l3_pct = patch.l3Pct
  if (patch.blocked !== undefined) row.blocked = patch.blocked
  if (patch.note !== undefined) row.note = patch.note
  const { error } = await db.from('referral_codes').update(row).eq('id', codeId)
  return error?.message ?? null
}

/** Blokada / odblokowanie polecenia; blokada cofa naliczone prowizje z tego polecenia. */
export async function adminSetReferralStatus(id: string, status: 'active' | 'blocked', reason: string | null) {
  const db = createServiceRoleClient()
  const { error } = await db
    .from('referrals')
    .update({
      status,
      block_reason: status === 'blocked' ? reason || 'admin' : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
  if (error) return error.message
  if (status === 'blocked') {
    await db
      .from('referral_commissions')
      .update({ status: 'reversed', updated_at: new Date().toISOString() })
      .eq('referral_id', id)
      .eq('status', 'accrued')
  }
  return null
}

/** Usunięcie błędnie przypisanego polecenia (razem z jego prowizjami; odliczenia na wystawionych fakturach zostają). */
export async function adminDeleteReferral(id: string) {
  const { error } = await createServiceRoleClient().from('referrals').delete().eq('id', id)
  return error?.message ?? null
}
