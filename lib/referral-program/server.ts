import { createServiceRoleClient } from '@/lib/supabase/server'
import { billingCompany } from '@/lib/billing/seller'
import { HOME_CURRENCY } from '@/lib/invoicing/home-currency'
import {
  anonymizeLevelTwo,
  cleanNipDigits,
  commissionAmount,
  commissionBase,
  commissionStatusFor,
  detectAbuse,
  normalizeCode,
  parseSettings,
  randomCode,
  round2,
  type ReferralSettings,
} from './core'
import { REF_TEXTS } from './texts'

/**
 * Program polecający – zapis i odczyt z bazy (tylko serwer, klucz service role).
 * Tabele: referral_codes, referrals, referral_commissions, referral_invoice_lines (migracja 221).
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
    .upsert({ key: SETTINGS_KEY, value: JSON.stringify(s), updated_at: new Date().toISOString() }, { onConflict: 'key' })
  return error?.message ?? null
}

export interface CodeRow {
  user_id: string
  code: string
  credit_company_id: string | null
  l1_pct: number | null
  l2_pct: number | null
  blocked: boolean
  note: string | null
}

/** Firmy, w których osoba jest właścicielem (nieusunięte, nie demo). */
export async function ownedCompanies(userId: string, db: Db = createServiceRoleClient()) {
  const { data: cu } = await db.from('company_users').select('company_id').eq('user_id', userId).eq('role', 'company_owner')
  const ids = [...new Set((cu ?? []).map(r => String(r.company_id)))]
  if (!ids.length) return [] as { id: string; name: string; nip: string | null }[]
  const { data } = await db.from('companies').select('id, name, nip, deleted_at, is_demo').in('id', ids)
  return (data ?? [])
    .filter(c => !c.deleted_at && !c.is_demo)
    .map(c => ({ id: String(c.id), name: String(c.name ?? ''), nip: (c.nip as string | null) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Link polecający osoby; tworzy go przy pierwszym wejściu do zakładki. */
export async function ensureCode(userId: string): Promise<CodeRow> {
  const db = createServiceRoleClient()
  const { data: existing } = await db.from('referral_codes').select('*').eq('user_id', userId).maybeSingle()
  if (existing) return existing as CodeRow
  const companies = await ownedCompanies(userId, db)
  for (let i = 0; i < 5; i++) {
    const { data, error } = await db
      .from('referral_codes')
      .insert({ user_id: userId, code: randomCode(), credit_company_id: companies[0]?.id ?? null })
      .select('*')
      .single()
    if (data) return data as CodeRow
    // Ten sam kod u kogoś innego (unikalność) – losujemy jeszcze raz; równoległe utworzenie – czytamy istniejący
    const { data: again } = await db.from('referral_codes').select('*').eq('user_id', userId).maybeSingle()
    if (again) return again as CodeRow
    if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message)
  }
  throw new Error('Nie udało się utworzyć linku polecającego')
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
  const code = normalizeCode(input.code)
  if (!code) return { error: 'bad_code' }
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  if (!settings.enabled) return { error: 'disabled' }
  const { data: owner } = await db.from('referral_codes').select('user_id, blocked').eq('code', code).maybeSingle()
  if (!owner) return { error: 'unknown_code' }
  const referrer = String(owner.user_id)

  const nip = cleanNipDigits(input.referredNip) || null
  const [{ data: up }, { data: referrerCu }, { data: sameNip }] = await Promise.all([
    db.from('referrals').select('referrer_user_id, status').eq('referred_user_id', referrer).maybeSingle(),
    db.from('company_users').select('company_id').eq('user_id', referrer),
    nip ? db.from('referrals').select('id').eq('referred_nip', nip).limit(1) : Promise.resolve({ data: [] as { id: string }[] }),
  ])
  const companyIds = [...new Set((referrerCu ?? []).map(r => String(r.company_id)))]
  const { data: referrerCompanies } = companyIds.length
    ? await db.from('companies').select('nip').in('id', companyIds)
    : { data: [] as { nip: string | null }[] }

  const reason = detectAbuse({
    referrerUserId: referrer,
    referredUserId: input.referredUserId,
    referredNip: nip,
    referrerNips: (referrerCompanies ?? []).map(c => String(c.nip ?? '')).filter(Boolean),
    alreadyReferredNip: (sameNip ?? []).length > 0,
    codeBlocked: owner.blocked === true,
  })
  // Poziom 2: tylko gdy polecający sam przyszedł z aktywnego polecenia
  const level2 = up && up.status === 'active' ? String(up.referrer_user_id) : null

  const { data, error } = await db
    .from('referrals')
    .insert({
      code,
      referrer_user_id: referrer,
      level2_user_id: level2 && level2 !== input.referredUserId ? level2 : null,
      referred_user_id: input.referredUserId,
      referred_company_id: input.referredCompanyId,
      referred_nip: nip,
      referred_kind: input.isOffice ? 'office' : 'company',
      discount_pct: reason ? 0 : settings.discountPct,
      status: reason ? 'blocked' : 'active',
      block_reason: reason,
    })
    .select('id, status')
    .single()
  if (error) return { error: error.message }
  return { id: data.id as string, status: data.status as string }
}

interface ReferralRow {
  id: string
  referrer_user_id: string
  level2_user_id: string | null
  referred_user_id: string
  referred_company_id: string | null
  referred_nip: string | null
  referred_kind: 'company' | 'office'
  discount_pct: number
  status: 'active' | 'blocked'
  block_reason: string | null
  created_at: string
}

/** Aktywne polecenia przypisane do firm: firma z rejestracji i inne firmy, których polecony jest właścicielem. */
async function activeReferralIndex(db: Db) {
  const { data } = await db.from('referrals').select('*').eq('status', 'active')
  const refs = (data ?? []) as ReferralRow[]
  const byCompany = new Map<string, ReferralRow>()
  const byNip = new Map<string, ReferralRow>()
  if (!refs.length) return { refs, byCompany, byNip }
  const byUser = new Map(refs.map(r => [String(r.referred_user_id), r]))
  for (const r of refs) if (r.referred_company_id) byCompany.set(String(r.referred_company_id), r)
  const { data: cu } = await db
    .from('company_users')
    .select('company_id, user_id')
    .eq('role', 'company_owner')
    .in('user_id', [...byUser.keys()])
  for (const row of cu ?? []) {
    const r = byUser.get(String(row.user_id))
    if (r && !byCompany.has(String(row.company_id))) byCompany.set(String(row.company_id), r)
  }
  if (byCompany.size) {
    const { data: comps } = await db.from('companies').select('id, nip').in('id', [...byCompany.keys()])
    for (const c of comps ?? []) {
      const nip = cleanNipDigits(c.nip)
      const r = byCompany.get(String(c.id))
      if (nip && r && !byNip.has(nip)) byNip.set(nip, r)
    }
  }
  for (const r of refs) {
    const nip = cleanNipDigits(r.referred_nip)
    if (nip && !byNip.has(nip)) byNip.set(nip, r)
  }
  return { refs, byCompany, byNip }
}

async function codesFor(db: Db, userIds: string[]) {
  const map = new Map<string, CodeRow>()
  if (!userIds.length) return map
  const { data } = await db.from('referral_codes').select('*').in('user_id', [...new Set(userIds)])
  for (const c of (data ?? []) as CodeRow[]) map.set(String(c.user_id), c)
  return map
}

/**
 * Naliczanie prowizji: przegląda faktury MiSK (firma rozliczeniowa) wystawione od daty startu,
 * dopasowuje nabywcę do poleconej firmy (harmonogram faktury cyklicznej albo NIP nabywcy)
 * i zapisuje prowizję poziomu 1 i 2, gdy faktura jest opłacona. Faktura anulowana albo znów
 * nieopłacona cofa prowizję (status 'reversed'). Można uruchamiać wielokrotnie.
 */
export async function syncReferralCommissions(deadline = Date.now() + 20_000): Promise<{ added: number; changed: number; error?: string }> {
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  const seller = await billingCompany()
  if (!seller) return { added: 0, changed: 0, error: 'Brak firmy wystawiającej faktury MiSK' }
  const { refs, byCompany, byNip } = await activeReferralIndex(db)
  if (!refs.length) return { added: 0, changed: 0 }
  const codes = await codesFor(db, refs.flatMap(r => [r.referrer_user_id, r.level2_user_id ?? '']).filter(Boolean))

  const { data: schedules } = await db
    .from('recurring_invoices')
    .select('id, buyer_company_id, usage_company_id')
    .eq('company_id', seller.id)
  const scheduleCompany = new Map((schedules ?? []).map(s => [String(s.id), String(s.buyer_company_id ?? s.usage_company_id ?? '')]))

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
      .range(from, from + 499)
    if (error) return { added, changed, error: error.message }
    if (!invoices?.length) break

    const matched = invoices
      .map(inv => {
        const cid = inv.recurring_id ? scheduleCompany.get(String(inv.recurring_id)) : ''
        const ref = (cid && byCompany.get(cid)) || byNip.get(cleanNipDigits(inv.buyer_nip))
        return ref && String(inv.issue_date) >= String(ref.created_at).slice(0, 10) ? { inv, ref } : null
      })
      .filter((m): m is NonNullable<typeof m> => !!m)
    if (matched.length) {
      const ids = matched.map(m => String(m.inv.id))
      const [{ data: lines }, { data: existing }] = await Promise.all([
        db.from('referral_invoice_lines').select('invoice_id, amount_net').in('invoice_id', ids),
        db.from('referral_commissions').select('id, source_invoice_id, level, status').in('source_invoice_id', ids),
      ])
      const deducted = new Map<string, number>()
      for (const l of lines ?? []) deducted.set(String(l.invoice_id), (deducted.get(String(l.invoice_id)) ?? 0) + Number(l.amount_net))
      const have = new Map((existing ?? []).map(e => [`${e.source_invoice_id}:${e.level}`, e]))

      const inserts: Record<string, unknown>[] = []
      for (const { inv, ref } of matched) {
        const status = commissionStatusFor(inv)
        if (!status) continue
        const base = commissionBase(Number(inv.net_total), deducted.get(String(inv.id)) ?? 0)
        const levels: { level: 1 | 2; user: string | null; pct: number }[] = [
          { level: 1, user: ref.referrer_user_id, pct: codes.get(ref.referrer_user_id)?.l1_pct ?? settings.l1Pct },
          { level: 2, user: ref.level2_user_id, pct: (ref.level2_user_id ? codes.get(ref.level2_user_id)?.l2_pct : null) ?? settings.l2Pct },
        ]
        for (const l of levels) {
          if (!l.user || codes.get(l.user)?.blocked) continue
          const prev = have.get(`${inv.id}:${l.level}`)
          if (prev) {
            if (prev.status !== status) {
              await db.from('referral_commissions').update({ status, updated_at: new Date().toISOString() }).eq('id', prev.id)
              changed++
            }
            continue
          }
          if (status !== 'accrued' || Number(l.pct) <= 0 || base <= 0) continue
          inserts.push({
            referral_id: ref.id,
            beneficiary_user_id: l.user,
            level: l.level,
            source_invoice_id: inv.id,
            source_month: String(inv.issue_date).slice(0, 7),
            base_net: base,
            pct: Number(l.pct),
            amount: commissionAmount(base, Number(l.pct)),
            currency: String(inv.currency ?? HOME_CURRENCY),
            status: 'accrued',
          })
        }
      }
      if (inserts.length) {
        const { error: insErr } = await db.from('referral_commissions').upsert(inserts, { onConflict: 'source_invoice_id,level', ignoreDuplicates: true })
        if (insErr) return { added, changed, error: insErr.message }
        added += inserts.length
      }
    }
    if (invoices.length < 500) break
  }
  return { added, changed }
}

/** Saldo do odliczenia: naliczone prowizje minus odliczenia na nieanulowanych fakturach MiSK. */
export async function balancesFor(userIds: string[], db: Db = createServiceRoleClient()) {
  const out = new Map<string, { earned: number; used: number; balance: number }>()
  const ids = [...new Set(userIds)].filter(Boolean)
  for (const id of ids) out.set(id, { earned: 0, used: 0, balance: 0 })
  if (!ids.length) return out
  const [{ data: com }, { data: lines }] = await Promise.all([
    db.from('referral_commissions').select('beneficiary_user_id, amount').eq('status', 'accrued').in('beneficiary_user_id', ids),
    db.from('referral_invoice_lines').select('user_id, amount_net, invoice:sales_invoices(status)').eq('kind', 'credit').in('user_id', ids),
  ])
  for (const c of com ?? []) {
    const b = out.get(String(c.beneficiary_user_id))
    if (b) b.earned += Number(c.amount)
  }
  for (const l of lines ?? []) {
    const inv = (Array.isArray(l.invoice) ? l.invoice[0] : l.invoice) as { status?: string } | null
    if (inv?.status === 'cancelled') continue
    const b = out.get(String(l.user_id))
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
 * Co odjąć na fakturze MiSK dla firmy-nabywcy: rabat (gdy firma przyszła z polecenia)
 * i saldo prowizji polecającego (gdy to jego firma do odliczeń). null = faktura nie jest fakturą MiSK.
 */
export async function referralDeductionsFor(sellerCompanyId: string, buyerCompanyId: string | null) {
  if (!buyerCompanyId) return null
  const seller = await billingCompany()
  if (!seller || String(seller.id) !== String(sellerCompanyId)) return null
  const db = createServiceRoleClient()
  const settings = await getReferralSettings(db)
  if (!settings.enabled) return null
  const { byCompany } = await activeReferralIndex(db)
  const ref = byCompany.get(String(buyerCompanyId))
  const { data: code } = await db
    .from('referral_codes')
    .select('user_id, blocked')
    .eq('credit_company_id', buyerCompanyId)
    .eq('blocked', false)
    .limit(1)
    .maybeSingle()
  let credit: { userId: string; balance: number } | null = null
  if (code) {
    const b = (await balancesFor([String(code.user_id)], db)).get(String(code.user_id))
    if (b && b.balance > 0) credit = { userId: String(code.user_id), balance: b.balance }
  }
  const discountPct = ref ? Number(ref.discount_pct) || 0 : 0
  if (!discountPct && !credit) return null
  return { discountPct, credit }
}

export async function recordInvoiceLines(invoiceId: string, lines: { kind: 'discount' | 'credit'; userId: string | null; amountNet: number; currency: string }[]) {
  const rows = lines
    .filter(l => l.amountNet > 0)
    .map(l => ({ invoice_id: invoiceId, kind: l.kind, user_id: l.userId, amount_net: round2(l.amountNet), currency: l.currency }))
  if (!rows.length) return
  const { error } = await createServiceRoleClient().from('referral_invoice_lines').upsert(rows, { onConflict: 'invoice_id,kind' })
  if (error) console.error('[referral] odliczenia na fakturze:', error.message)
}

/** Zakładka „Program polecający”: poziom 1 z nazwami, poziom 2 tylko rodzaj i kwota (ochrona danych). */
export async function referralSummary(userId: string) {
  const db = createServiceRoleClient()
  const [settings, code] = await Promise.all([getReferralSettings(db), ensureCode(userId)])
  const [{ data: l1 }, { data: l2 }, { data: com }, { data: used }, companies, balances] = await Promise.all([
    db.from('referrals').select('id, referred_user_id, referred_company_id, referred_kind, status, created_at').eq('referrer_user_id', userId).order('created_at', { ascending: false }),
    db.from('referrals').select('id, referred_kind, status').eq('level2_user_id', userId).eq('status', 'active'),
    db.from('referral_commissions').select('referral_id, level, amount, source_month, currency').eq('beneficiary_user_id', userId).eq('status', 'accrued'),
    db.from('referral_invoice_lines').select('amount_net, created_at, invoice:sales_invoices(status)').eq('kind', 'credit').eq('user_id', userId),
    ownedCompanies(userId, db),
    balancesFor([userId], db),
  ])

  const companyIds = (l1 ?? []).map(r => r.referred_company_id).filter(Boolean) as string[]
  const userIds = (l1 ?? []).map(r => r.referred_user_id).filter(Boolean) as string[]
  const [{ data: comps }, { data: users }] = await Promise.all([
    companyIds.length ? db.from('companies').select('id, name').in('id', companyIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    userIds.length ? db.from('users').select('id, name').in('id', userIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ])
  const compName = new Map((comps ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const userName = new Map((users ?? []).map(u => [String(u.id), String(u.name ?? '')]))

  const lastMonth = (com ?? []).reduce((m, c) => (String(c.source_month) > m ? String(c.source_month) : m), '')
  const byRef = new Map<string, { total: number; last: number }>()
  const months = new Map<string, { l1: number; l2: number; used: number }>()
  const month = (k: string) => {
    if (!months.has(k)) months.set(k, { l1: 0, l2: 0, used: 0 })
    return months.get(k)!
  }
  for (const c of com ?? []) {
    const k = String(c.referral_id)
    const e = byRef.get(k) ?? { total: 0, last: 0 }
    e.total += Number(c.amount)
    if (String(c.source_month) === lastMonth) e.last += Number(c.amount)
    byRef.set(k, e)
    const m = month(String(c.source_month))
    if (Number(c.level) === 1) m.l1 += Number(c.amount)
    else m.l2 += Number(c.amount)
  }
  for (const u of used ?? []) {
    const inv = (Array.isArray(u.invoice) ? u.invoice[0] : u.invoice) as { status?: string } | null
    if (inv?.status === 'cancelled') continue
    month(String(u.created_at).slice(0, 7)).used += Number(u.amount_net)
  }

  const level1 = (l1 ?? []).map(r => ({
    name: compName.get(String(r.referred_company_id)) || userName.get(String(r.referred_user_id)) || '—',
    kind: r.referred_kind === 'office' ? 'office' : 'company',
    since: String(r.created_at).slice(0, 10),
    status: r.status === 'blocked' ? 'blocked' : 'active',
    amount: round2(byRef.get(String(r.id))?.total ?? 0),
    lastMonth: round2(byRef.get(String(r.id))?.last ?? 0),
  }))
  // Poziom 2: bez identyfikatorów, nazw, dat i bez wskazania, który polecony kogo przyprowadził
  const level2 = anonymizeLevelTwo((l2 ?? []).map(r => ({ kind: String(r.referred_kind), amount: byRef.get(String(r.id))?.total ?? 0 })))

  return {
    settings: { enabled: settings.enabled, l1Pct: code.l1_pct ?? settings.l1Pct, l2Pct: code.l2_pct ?? settings.l2Pct, discountPct: settings.discountPct },
    code: code.code,
    blocked: code.blocked,
    creditCompanyId: code.credit_company_id,
    companies: companies.map(c => ({ id: c.id, name: c.name })),
    balance: balances.get(userId) ?? { earned: 0, used: 0, balance: 0 },
    currency: String(com?.[0]?.currency ?? ''),
    level1,
    level2,
    months: [...months.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, v]) => ({ month: m, l1: round2(v.l1), l2: round2(v.l2), used: round2(v.used) })),
  }
}

export async function setCreditCompany(userId: string, companyId: string | null): Promise<string | null> {
  const db = createServiceRoleClient()
  if (companyId) {
    const owned = await ownedCompanies(userId, db)
    if (!owned.some(c => c.id === companyId)) return REF_TEXTS.onlyOwnCompany
  }
  await ensureCode(userId)
  const { error } = await db
    .from('referral_codes')
    .update({ credit_company_id: companyId, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
  return error?.message ?? null
}

/** Panel superadmina: linki, polecenia, salda. */
export async function referralAdminOverview() {
  const db = createServiceRoleClient()
  const [settings, { data: codes }, { data: refs }, { data: com }] = await Promise.all([
    getReferralSettings(db),
    db.from('referral_codes').select('*').order('created_at', { ascending: false }),
    db.from('referrals').select('*').order('created_at', { ascending: false }),
    db.from('referral_commissions').select('referral_id, beneficiary_user_id, level, amount, status'),
  ])
  const userIds = new Set<string>()
  const companyIds = new Set<string>()
  for (const c of codes ?? []) {
    userIds.add(String(c.user_id))
    if (c.credit_company_id) companyIds.add(String(c.credit_company_id))
  }
  for (const r of refs ?? []) {
    userIds.add(String(r.referrer_user_id))
    userIds.add(String(r.referred_user_id))
    if (r.level2_user_id) userIds.add(String(r.level2_user_id))
    if (r.referred_company_id) companyIds.add(String(r.referred_company_id))
  }
  const [{ data: users }, { data: comps }, balances] = await Promise.all([
    userIds.size ? db.from('users').select('id, name, email').in('id', [...userIds]) : Promise.resolve({ data: [] as { id: string; name: string; email: string }[] }),
    companyIds.size ? db.from('companies').select('id, name, nip').in('id', [...companyIds]) : Promise.resolve({ data: [] as { id: string; name: string; nip: string }[] }),
    balancesFor([...userIds], db),
  ])
  const u = new Map((users ?? []).map(x => [String(x.id), { name: x.name as string, email: x.email as string }]))
  const c = new Map((comps ?? []).map(x => [String(x.id), { name: x.name as string, nip: x.nip as string | null }]))
  const perRef = new Map<string, { l1: number; l2: number }>()
  for (const x of com ?? []) {
    if (x.status !== 'accrued') continue
    const e = perRef.get(String(x.referral_id)) ?? { l1: 0, l2: 0 }
    if (Number(x.level) === 1) e.l1 += Number(x.amount)
    else e.l2 += Number(x.amount)
    perRef.set(String(x.referral_id), e)
  }
  const refCount = new Map<string, number>()
  for (const r of refs ?? []) refCount.set(String(r.referrer_user_id), (refCount.get(String(r.referrer_user_id)) ?? 0) + 1)

  return {
    settings,
    codes: (codes ?? []).map(x => ({
      userId: String(x.user_id),
      user: u.get(String(x.user_id)) ?? null,
      code: x.code as string,
      creditCompany: x.credit_company_id ? c.get(String(x.credit_company_id))?.name ?? null : null,
      l1Pct: x.l1_pct === null ? null : Number(x.l1_pct),
      l2Pct: x.l2_pct === null ? null : Number(x.l2_pct),
      blocked: x.blocked === true,
      note: (x.note as string | null) ?? null,
      referrals: refCount.get(String(x.user_id)) ?? 0,
      ...(balances.get(String(x.user_id)) ?? { earned: 0, used: 0, balance: 0 }),
    })),
    referrals: (refs ?? []).map(r => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      referrer: u.get(String(r.referrer_user_id)) ?? null,
      level2: r.level2_user_id ? u.get(String(r.level2_user_id)) ?? null : null,
      referredUser: u.get(String(r.referred_user_id)) ?? null,
      referredCompany: r.referred_company_id ? c.get(String(r.referred_company_id)) ?? null : null,
      nip: (r.referred_nip as string | null) ?? null,
      kind: r.referred_kind as string,
      discountPct: Number(r.discount_pct),
      status: r.status as string,
      blockReason: (r.block_reason as string | null) ?? null,
      l1: round2(perRef.get(String(r.id))?.l1 ?? 0),
      l2: round2(perRef.get(String(r.id))?.l2 ?? 0),
    })),
  }
}

export async function adminUpdateCode(userId: string, patch: { l1Pct?: number | null; l2Pct?: number | null; blocked?: boolean; note?: string | null }) {
  const db = createServiceRoleClient()
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.l1Pct !== undefined) row.l1_pct = patch.l1Pct
  if (patch.l2Pct !== undefined) row.l2_pct = patch.l2Pct
  if (patch.blocked !== undefined) row.blocked = patch.blocked
  if (patch.note !== undefined) row.note = patch.note
  const { error } = await db.from('referral_codes').update(row).eq('user_id', userId)
  return error?.message ?? null
}

/** Blokada / odblokowanie polecenia; blokada cofa naliczone prowizje z tego polecenia. */
export async function adminSetReferralStatus(id: string, status: 'active' | 'blocked', reason: string | null) {
  const db = createServiceRoleClient()
  const { error } = await db
    .from('referrals')
    .update({ status, block_reason: status === 'blocked' ? reason || 'admin' : null, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return error.message
  if (status === 'blocked') {
    await db.from('referral_commissions').update({ status: 'reversed', updated_at: new Date().toISOString() }).eq('referral_id', id).eq('status', 'accrued')
  }
  return null
}
