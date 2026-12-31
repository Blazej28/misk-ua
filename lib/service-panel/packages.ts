import { DEFAULT_VAT_RATE } from '@/lib/country'
import { officeClientIds, officeCompanyIds, verifiedOfficeIds } from '@/lib/office-commission/server'
import { MISK_PLATFORM_COMPANY_ID } from '@/lib/platform/misk-company'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { OFFICE_CLIENT_DISCOUNT } from '@/lib/pricing/office-client'
import { round2 } from '@/lib/utils'
import { billingCompany } from '@/lib/billing/seller'
import {
  parseStorageBilling,
  storageBilledIn,
  storageBillingFromSetting,
  countCharge,
  storageCharge,
  whatsappCharge,
  STORAGE_BILLING_SETTING,
  type StorageBilling,
  type CountCharge,
  type StorageCharge,
  type WhatsAppCharge,
} from '@/lib/billing/storage-plan'
import { countFiles, countOutgoing, countQuestions, periodOf, storageBytes } from '@/lib/billing/usage'
import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { addDays, fillPeriod } from '@/lib/invoicing/recurring'
import { referralDeductionsFor } from '@/lib/referral-program/server'
import { REF_TEXTS } from '@/lib/referral-program/texts'
import {
  officeLinks,
  officeClientCounts,
  packageCharge,
  packageInMonth,
  paidYearCovering,
  effectivePackage,
  TRIAL_PACKAGE,
  officeClientPromotion,
  withFreeTrial,
  FREE_PACKAGE,
  type CompanyPackage,
  type CompanyPromotion,
  type MiskPackage,
  type PackagePrice,
  packageReferralItems,
} from './core'
import { moduleLabel, type ModuleKey } from '@/lib/modules'
import { addonsPrice, billableAddons } from '@/lib/modules/addons'
import { allAddons } from '@/lib/modules/addons-server'
import { getModulePlans } from '@/lib/modules/plans-server'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/**
 * Pakiety MiSK (etap 2 panelu „Obsługa programu MiSK”): cennik pakietów, pakiet każdej firmy
 * i szkice faktur Goldfish za pakiet w miesiącu. Ograniczanie funkcji pakietem to etap 3.
 */

const missing = (m: string) => /does not exist|Could not find the table|schema cache/i.test(m)
const now = () => new Date().toISOString()
/** Decyzja właściciela z 22.12.2026: pakiet płaci się tylko co miesiąc. Naliczanie roku zostaje w packageCharge(). */
const BILLING_PERIOD = 'month'

/** Najnowszy ogłoszony cennik. Cenę za konkretny miesiąc daje packageInMonth() z listPackagePrices(). */
export async function listPackages(): Promise<MiskPackage[]> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('misk_packages')
    .select(
      'code, name, price_net, yearly_months, included_gb, included_wa, included_questions, included_docs, included_photos, sort, description, active',
    )
    .order('sort')
  if (error) {
    if (missing(error.message)) return []
    throw new Error(error.message)
  }
  return (data ?? []).map(p => ({
    code: String(p.code),
    name: String(p.name),
    price_net: Number(p.price_net) || 0,
    yearly_months: Number(p.yearly_months) || 12,
    included_gb: Number(p.included_gb) || 0,
    included_wa: Number(p.included_wa) || 0,
    included_questions: Number(p.included_questions) || 0,
    included_docs: Number(p.included_docs) || 0,
    included_photos: Number(p.included_photos) || 0,
    sort: Number(p.sort) || 0,
    description: p.description ?? null,
    active: p.active !== false,
  }))
}

/** Ceny pakietów w czasie (migracja 481). Błąd odczytu przerywa: szkic z niepewną ceną jest gorszy niż brak szkicu. */
export async function listPackagePrices(): Promise<PackagePrice[]> {
  const { data, error } = await createServiceRoleClient()
    .from('misk_package_prices')
    .select('package_code, valid_from, name, price_net, yearly_months')
    .order('valid_from')
  if (error) throw new Error(error.message)
  return (data ?? []).map(p => ({
    package_code: String(p.package_code),
    valid_from: String(p.valid_from).slice(0, 10),
    name: String(p.name),
    price_net: Number(p.price_net) || 0,
    yearly_months: Number(p.yearly_months) || 12,
  }))
}

/** Dopłaty do pakietu: ustawienia z bazy albo domyślne. */
export async function getStorageBilling(): Promise<StorageBilling> {
  const { data, error } = await createServiceRoleClient()
    .from('system_settings')
    .select('value')
    .eq('key', STORAGE_BILLING_SETTING)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return storageBillingFromSetting(data?.value as string | null | undefined)
}

export async function saveStorageBilling(raw: unknown): Promise<{ error?: string }> {
  const s = parseStorageBilling(raw)
  if ('error' in s) return s
  const { error } = await createServiceRoleClient()
    .from('system_settings')
    .upsert({ key: STORAGE_BILLING_SETTING, value: JSON.stringify(s), updated_at: now() }, { onConflict: 'key' })
  return error ? { error: error.message } : {}
}

/**
 * Zapis cennika: tylko istniejące pakiety (nazwa, cena, rok w cenie X miesięcy, limity w cenie, opis, aktywny).
 * Zmieniona nazwa, cena albo „rok w cenie” dostaje datę od `priceMonth` (RRRR-MM): wcześniejsze miesiące liczą się po starej.
 */
export async function savePackages(rows: unknown, userId: string, priceMonth?: unknown): Promise<{ error?: string }> {
  if (!Array.isArray(rows)) return { error: 'Brak pakietów do zapisu' }
  const from = priceMonth == null ? now().slice(0, 7) : String(priceMonth)
  if (!MONTH.test(from)) return { error: 'Wybierz miesiąc, od którego obowiązuje cena' }
  const packages: Record<string, unknown>[] = []
  for (const raw of rows as Record<string, unknown>[]) {
    const code = String(raw?.code ?? '')
    const name = String(raw?.name ?? '').trim()
    const price = Number(raw?.price_net)
    const yearly = Number(raw?.yearly_months)
    const gb = Number(raw?.included_gb)
    if (!code || !name) return { error: 'Pakiet musi mieć nazwę' }
    if (!Number.isFinite(price) || price < 0) return { error: `${name}: cena musi być liczbą od 0` }
    if (!Number.isFinite(yearly) || yearly <= 0 || yearly > 12)
      return { error: `${name}: rok w cenie od 1 do 12 miesięcy` }
    if (!Number.isFinite(gb) || gb < 0 || gb > 100_000) return { error: `${name}: GB w cenie muszą być liczbą od 0` }
    const wa = Number(raw?.included_wa)
    const questions = Number(raw?.included_questions)
    const docs = Number(raw?.included_docs)
    const photos = Number(raw?.included_photos)
    if (![wa, questions, docs, photos].every(n => Number.isInteger(n) && n >= 0 && n <= 1_000_000))
      return { error: `${name}: liczby wiadomości, pytań, dokumentów i zdjęć w cenie muszą być całkowite, od 0` }
    packages.push({
      code,
      name: name.slice(0, 60),
      price_net: round2(price),
      yearly_months: Math.round(yearly * 10) / 10,
      included_gb: round2(gb),
      included_wa: wa,
      included_questions: questions,
      included_docs: docs,
      included_photos: photos,
      description: raw?.description ? String(raw.description).slice(0, 300) : null,
      active: raw?.active !== false,
    })
  }
  // Katalog i historia cen w jednej transakcji (migracja 487)
  const { error } = await createServiceRoleClient().rpc('misk_save_packages', {
    p_packages: packages,
    p_valid_from: `${from}-01`,
    p_user: userId,
  })
  return error ? { error: error.message } : {}
}

export async function companyPackages(): Promise<Map<string, CompanyPackage>> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('misk_company_packages')
    .select('company_id, package_code, price_override, discount_pct, billing_period, office_pays, since, note')
  if (error) {
    if (missing(error.message)) return new Map()
    throw new Error(error.message)
  }
  return new Map(
    (data ?? []).map(r => [
      String(r.company_id),
      {
        package_code: String(r.package_code),
        price_override: r.price_override == null ? null : Number(r.price_override),
        discount_pct: Number(r.discount_pct) || 0,
        billing_period: r.billing_period === 'year' ? 'year' : 'month',
        office_pays: r.office_pays === true,
        since: String(r.since ?? ''),
        note: r.note ?? null,
      } satisfies CompanyPackage,
    ]),
  )
}

export async function companyPromotions(): Promise<Map<string, CompanyPromotion>> {
  const db = createServiceRoleClient()
  const { data, error } = await allRows(
    db.from('misk_company_promotions').select('company_id, code, free_until, discount_pct, discount_until'),
  )
  if (error) {
    if (missing(error.message)) return new Map()
    throw new Error(error.message)
  }
  return new Map(
    (data ?? []).map(p => [
      String(p.company_id),
      {
        code: String(p.code),
        free_until: p.free_until ?? null,
        discount_pct: Number(p.discount_pct) || 0,
        discount_until: p.discount_until ?? null,
      },
    ]),
  )
}

/** Ustawienie pakietu firmy (z historią zmian). */
export async function setCompanyPackage(
  companyId: string,
  raw: Record<string, unknown>,
  userId: string,
): Promise<{ error?: string }> {
  const db = createServiceRoleClient()
  const packages = await listPackages()
  const code = String(raw.package_code ?? '')
  if (!packages.some(p => p.code === code)) return { error: 'Wybierz pakiet z listy' }
  const override = raw.price_override === '' || raw.price_override == null ? null : Number(raw.price_override)
  if (override != null && (!Number.isFinite(override) || override < 0))
    return { error: 'Cena indywidualna musi być liczbą od 0' }
  const pct = Number(raw.discount_pct ?? 0)
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: 'Rabat od 0 do 100%' }
  const since = String(raw.since ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return { error: 'Podaj datę „Od kiedy”' }
  const { data: company } = await db.from('companies').select('id').eq('id', companyId).maybeSingle()
  if (!company) return { error: 'Nie ma takiej firmy' }
  const row = {
    company_id: companyId,
    package_code: code,
    price_override: override == null ? null : round2(override),
    discount_pct: round2(pct),
    billing_period: BILLING_PERIOD,
    // „Biuro płaci za klienta” wycofane 17.12.2026: biuro nie płaci za klientów (płaci 11% od swoich faktur)
    office_pays: false,
    since,
    note: raw.note ? String(raw.note).slice(0, 300) : null,
  }
  const { company_id: _c, ...change } = row
  // Pakiet i wpis w historii w jednej transakcji (migracja 487)
  const { error } = await db.rpc('misk_set_company_package', { p_row: row, p_change: change, p_user: userId })
  return error ? { error: error.message } : {}
}

export async function packageHistory(companyId: string) {
  const db = createServiceRoleClient()
  const [{ data: hist }, { data: inv }] = await Promise.all([
    db
      .from('misk_company_package_history')
      .select('change, changed_by, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(50),
    db
      .from('misk_package_invoices')
      .select('month, invoice_id, amount_net, created_at')
      .eq('company_id', companyId)
      .order('month', { ascending: false })
      .limit(24),
  ])
  const userIds = [...new Set((hist ?? []).map(h => String(h.changed_by ?? '')).filter(Boolean))]
  const { data: users } = userIds.length
    ? await rowsIn(userIds, part => db.from('users').select('id, name, email').in('id', part))
    : { data: [] as { id: string; name: string | null; email: string | null }[] }
  const who = new Map((users ?? []).map(u => [String(u.id), u.name || u.email || '']))
  const invIds = (inv ?? []).map(i => i.invoice_id).filter(Boolean) as string[]
  const { data: invoices } = invIds.length
    ? await db.from('sales_invoices').select('id, number, status, payment_status').in('id', invIds)
    : { data: [] as { id: string; number: string | null; status: string; payment_status: string | null }[] }
  const invMap = new Map((invoices ?? []).map(i => [String(i.id), i]))
  return {
    changes: (hist ?? []).map(h => ({
      at: h.created_at,
      by: who.get(String(h.changed_by ?? '')) ?? '',
      change: h.change,
    })),
    invoices: (inv ?? []).map(i => {
      const s = i.invoice_id ? invMap.get(String(i.invoice_id)) : null
      return {
        month: i.month,
        amount: Number(i.amount_net) || 0,
        number: s?.number ?? null,
        status: s ? s.status : 'usunięta',
        paid: s?.payment_status === 'paid',
      }
    }),
  }
}

function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10)
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const PAID_BUT_CANCELLED = 'jest anulowana, ale ma wpłatę – sprawdź ręcznie (zwrot albo nowa faktura)'

/**
 * Faktury, które nie są już rozliczeniem: anulowane bez wpłaty albo skorygowane do zera (`free`).
 * Anulowana z wpłatą (`paid`) wymaga decyzji człowieka – firma zapłaciła, więc nie naliczamy drugi raz.
 */
async function reversedInvoices(ids: string[]): Promise<{ free: Set<string>; paid: Set<string> } | { error: string }> {
  const free = new Set<string>()
  const paid = new Set<string>()
  const db = createServiceRoleClient()
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200)
    const [inv, kor] = await Promise.all([
      db.from('sales_invoices').select('id, status, payment_status, paid_amount, gross_total').in('id', part),
      allRows(
        db
          .from('sales_invoices')
          .select('corrected_invoice_id, gross_total')
          .in('corrected_invoice_id', part)
          .eq('status', 'issued'),
      ),
    ])
    const failed = inv.error ?? kor.error
    if (failed) return { error: failed.message }
    for (const f of inv.data ?? []) {
      const id = String(f.id)
      const corrections = (kor.data ?? []).filter(k => String(k.corrected_invoice_id) === id)
      const left = corrections.reduce((sum, k) => sum + Number(k.gross_total), Number(f.gross_total))
      if (f.status === 'cancelled') {
        const hasPayment = Number(f.paid_amount) > 0 || (f.payment_status ?? 'unpaid') !== 'unpaid'
        ;(hasPayment ? paid : free).add(id)
      } else if (corrections.length && round2(left) <= 0) free.add(id)
    }
  }
  return { free, paid }
}

export interface PrepareResult {
  created: { company: string; amount: number; note?: string }[]
  skipped: { company: string; reason: string }[]
}

/**
 * „Przygotuj faktury za miesiąc”: szkic faktury Goldfish dla każdej firmy z pakietem, która w tym miesiącu
 * ma coś do zapłaty. Firma z promocją „0 zł” i bez pakietu jest pomijana; jedna faktura na firmę i miesiąc.
 * Szkice wystawia się ręcznie w Fakturach sprzedaży Goldfish (sprawdzenie przed KSeF).
 * Gdy włączone są dopłaty, każda firma ponad limitem GB, wiadomości WhatsApp, pytań do MiSKi, dokumentów albo zdjęć swojego pakietu
 * (bez pakietu = Start) dostaje osobne pozycje – także w miesiącu bez opłaty za pakiet (płatność roczna, pakiet za 0 zł), ale nie w okresie próbnym.
 */
export async function preparePackageInvoices(
  month: string,
  userId: string,
): Promise<PrepareResult | { error: string }> {
  if (!MONTH.test(month)) return { error: 'Zły miesiąc' }
  const db = createServiceRoleClient()
  const seller = await billingCompany()
  if (!seller) return { error: 'Brak firmy wystawiającej faktury za MiSK' }
  // Znacznik bez faktury = szkic usunięty w Sprzedaży (ON DELETE SET NULL): miesiąc nie jest rozliczony,
  // więc zdejmujemy znacznik, żeby „Przygotuj” mogło przygotować fakturę ponownie (inaczej miesiąc przepada).
  await db.from('misk_package_invoices').delete().eq('month', month).is('invoice_id', null)
  const [packages, assigned, promos, companiesRes, membersRes, doneRes, accRes, storage, meteredRes, prices, yearsRes] =
    await Promise.all([
      listPackages(),
      companyPackages(),
      companyPromotions(),
      // Wszystkie firmy stronami: przy ponad 1000 reszta nie dostawała faktury i nie było jej nawet na liście pominiętych
      allRows(
        db
          .from('companies')
          .select('id, name, nip, street, address, postal_code, city, is_demo, created_at')
          .is('deleted_at', null)
          .neq('id', MISK_PLATFORM_COMPANY_ID),
      ),
      allRows(db.from('company_users').select('user_id, company_id, role')),
      allRows(db.from('misk_package_invoices').select('company_id, invoice_id').eq('month', month), {
        key: ['company_id', 'month'],
      }),
      db
        .from('company_bank_accounts')
        .select('id')
        .eq('company_id', seller.id)
        .order('is_default', { ascending: false })
        .limit(1),
      getStorageBilling(),
      // Firmy z fakturą cykliczną, która sama dolicza zużycie – bez drugiej opłaty za to samo
      allRows(
        db
          .from('recurring_invoices')
          .select('usage_company_id, usage_items')
          .eq('company_id', seller.id)
          .eq('active', true)
          .not('usage_company_id', 'is', null),
      ),
      listPackagePrices(),
      // Opłacone z góry lata: zmiana daty pakietu albo promocji nie może naliczyć tego samego roku drugi raz
      allRows(
        db
          .from('misk_package_invoices')
          .select('company_id, month, invoice_id, package_code, billing_period, period_from, period_to')
          .eq('billing_period', 'year')
          .not('invoice_id', 'is', null),
        { key: ['company_id', 'month'] },
      ),
    ])
  if (companiesRes.error) return { error: companiesRes.error.message }
  if (meteredRes.error) return { error: meteredRes.error.message }
  if (doneRes.error) return { error: doneRes.error.message }
  if (yearsRes.error) return { error: yearsRes.error.message }
  const companies = new Map((companiesRes.data ?? []).map(c => [String(c.id), c]))
  const links = officeLinks(
    (membersRes.data ?? []).map(m => ({
      user_id: String(m.user_id),
      company_id: String(m.company_id),
      role: String(m.role),
    })),
  )
  const counts = officeClientCounts(links, new Set(companies.keys()))
  // Weryfikacja biur (17.12.2026): „Własna księgowa” i „Nie biuro” to klienci – płacą pakiet jak firma
  const officeStatus = await verifiedOfficeIds(db)
  // Biuro od rejestracji, także bez klientów: wszystko w cenie 11%, więc bez pakietu, modułów i dopłat
  const offices = await officeCompanyIds(db, [...companies.keys()]).catch(e => ({ error: (e as Error).message }))
  if ('error' in offices) return offices
  const officeClients = await officeClientIds(db, [...companies.keys()]).catch(e => ({ error: (e as Error).message }))
  if ('error' in officeClients) return officeClients
  const done = new Map((doneRes.data ?? []).map(d => [String(d.company_id), String(d.invoice_id)]))
  const reversed = await reversedInvoices(
    [...(doneRes.data ?? []), ...(yearsRes.data ?? [])].flatMap(d => (d.invoice_id ? [String(d.invoice_id)] : [])),
  )
  if ('error' in reversed) return reversed
  // Cena i nazwa z miesiąca usługi, nie z dnia tworzenia szkicu
  const byCode = new Map(packages.map(p => [p.code, packageInMonth(p, prices, month)]))
  const issueDate = new Date().toISOString().slice(0, 10)
  const saleDate = monthEnd(month)
  const result: PrepareResult = { created: [], skipped: [] }
  const withExtras = storageBilledIn(storage, month)
  const metered = (companyId: string, prefix: string) =>
    (meteredRes.data ?? []).some(
      r => String(r.usage_company_id) === companyId && (r.usage_items ?? []).some((i: string) => i.startsWith(prefix)),
    )
  // Bez dopłat firma bez pakietu nie ma za co płacić
  const toBill: [string, CompanyPackage | null][] = [...assigned]
  let addons: Awaited<ReturnType<typeof allAddons>>
  let modulePlans: Awaited<ReturnType<typeof getModulePlans>>
  try {
    ;[addons, modulePlans] = await Promise.all([allAddons(), getModulePlans()])
  } catch (e) {
    return { error: (e as Error).message }
  }
  for (const id of companies.keys()) if (!assigned.has(id) && (withExtras || addons.has(id))) toBill.push([id, null])

  for (const [companyId, cp] of toBill) {
    const c = companies.get(companyId)
    if (!c || c.is_demo || companyId === seller.id) continue
    const name = String(c.name)
    const st = officeStatus.get(companyId) ?? 'pending'
    if (offices.has(companyId) || ((counts.get(companyId) ?? 0) > 0 && st !== 'own_accountant' && st !== 'rejected')) {
      if (cp)
        result.skipped.push({
          company: name,
          reason: st === 'verified' ? 'biuro – płaci 11% od swoich faktur' : 'biuro do weryfikacji (Opłata biur)',
        })
      continue
    }
    const earlier = done.get(companyId)
    // Anulowana albo skorygowana do zera: miesiąc nie jest rozliczony, tak jak po usunięciu szkicu
    const replaced = earlier && reversed.free.has(earlier) ? earlier : null
    if (earlier && !replaced) {
      if (reversed.paid.has(earlier)) {
        result.skipped.push({ company: name, reason: `faktura za ten miesiąc ${PAID_BUT_CANCELLED}` })
        continue
      }
      result.skipped.push({ company: name, reason: 'faktura za ten miesiąc już przygotowana' })
      continue
    }
    const pkg = cp ? byCode.get(cp.package_code) : null
    if (cp && !pkg) continue
    const trial = withFreeTrial(promos.get(companyId) ?? null, c.created_at as string | null)
    const promo = officeClients.has(companyId) ? officeClientPromotion(trial) : trial
    const charge = cp && pkg ? packageCharge(month, pkg, cp, promo, officeClients.has(companyId)) : null
    const paidYear =
      charge?.billed && charge.amount > 0
        ? paidYearCovering(
            (yearsRes.data ?? []).filter(
              y => String(y.company_id) === companyId && !reversed.free.has(String(y.invoice_id)),
            ),
            month,
            charge.period_from,
          )
        : null
    if (paidYear && reversed.paid.has(String(paidYear.invoice_id))) {
      result.skipped.push({
        company: name,
        reason: `faktura za rok pakietu do ${paidYear.period_to} ${PAID_BUT_CANCELLED}`,
      })
      continue
    }
    const samePaid = !!paidYear && paidYear.package_code === cp?.package_code
    const packageDue = !!charge?.billed && charge.amount > 0 && !samePaid
    let gb: StorageCharge | null = null
    let wa: WhatsAppCharge | null = null
    let asked: CountCharge | null = null
    let docs: CountCharge | null = null
    let photos: CountCharge | null = null
    if (withExtras && String(c.created_at ?? '').slice(0, 7) <= month) {
      const eff = effectivePackage(`${month}-01`, null, promo)
      // Pakiet zaczęty w trakcie miesiąca daje swój limit od razu
      const inForce = cp && cp.since <= saleDate ? cp.package_code : FREE_PACKAGE
      if (!eff.trial_until) {
        try {
          const period = periodOf(month)
          const limits = byCode.get(inForce)
          if (!metered(companyId, 'storage_gb'))
            gb = storageCharge(await storageBytes(companyId, period), limits?.included_gb ?? 0, storage)
          if (!metered(companyId, 'whatsapp_'))
            wa = whatsappCharge(await countOutgoing(companyId, period), limits?.included_wa ?? 0, storage)
          if (!metered(companyId, 'ai_'))
            asked = countCharge(
              await countQuestions(companyId, period),
              limits?.included_questions ?? 0,
              storage.question_price,
            )
          if (!metered(companyId, 'cost_invoices')) {
            const files = await countFiles(companyId, period)
            docs = countCharge(files.docs, limits?.included_docs ?? 0, storage.doc_price)
            photos = countCharge(files.photos, limits?.included_photos ?? 0, storage.photo_price)
          }
        } catch (e) {
          result.skipped.push({ company: name, reason: `nie policzono dopłat: ${(e as Error).message}` })
          continue
        }
      }
    }
    const storageDue = !!gb && gb.amount > 0
    const waDue = !!wa && wa.amount > 0
    const countsDue = [asked, docs, photos].some(x => (x?.amount ?? 0) > 0)
    // Dodatkowe moduły spoza pakietu, na które firma się zgodziła (po 2 darmowych miesiącach)
    const extraModules = billableAddons(
      addons.get(companyId) ?? [],
      month,
      cp && cp.since <= saleDate ? cp.package_code : FREE_PACKAGE,
      modulePlans,
    )
    const modulesPrice = addonsPrice(extraModules.length)
    if (!packageDue && !storageDue && !waDue && !countsDue && !modulesPrice) {
      if (charge)
        result.skipped.push({
          company: name,
          reason: samePaid
            ? `rok pakietu opłacony do ${paidYear.period_to}`
            : !charge.billed
              ? 'w tym miesiącu bez faktury'
              : charge.reasons.join(', ') || 'pakiet za 0 zł',
        })
      continue
    }
    // „Biuro płaci za klienta” wycofane 17.12.2026: fakturę za pakiet dostaje zawsze sama firma
    const buyer = c
    const items = [] as unknown as InvoiceInput['items']
    if (packageDue) {
      const pl = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
      const period = cp?.billing_period === 'year' ? `rok ${pl(charge.period_from)}–${pl(charge.period_to)}` : '{okres}'
      items.push({
        name: fillPeriod(`Abonament MiSK – pakiet ${charge.package} – ${period}`, `${month}-15`),
        quantity: charge.months,
        unit: 'mies.',
        unit_price: charge.monthly,
        discount_pct: charge.discount_pct,
        vat_rate: DEFAULT_VAT_RATE,
      } as InvoiceInput['items'][number])
    }
    // Program polecający: rabat poleconej firmy i saldo prowizji z linku tej firmy (najwyżej do zera)
    let referral: ReturnType<typeof packageReferralItems> = { items: [], lines: [], deducted: 0 }
    try {
      const ded = packageDue ? await referralDeductionsFor(seller.id, companyId) : null
      if (ded && charge)
        referral = packageReferralItems(charge.amount, ded, {
          discount: REF_TEXTS.discountLine(ded.discountPct),
          credit: REF_TEXTS.creditLine,
        })
    } catch (e) {
      console.error('[misk-packages] program polecający:', (e as Error).message)
    }
    items.push(...(referral.items as InvoiceInput['items']))
    if (gb && storageDue)
      items.push({
        name: fillPeriod(
          `Dodatkowa przestrzeń na dokumenty (ponad ${gb.included_gb} GB w pakiecie) – {okres}`,
          `${month}-15`,
        ),
        quantity: gb.packs,
        unit: `${storage.pack_gb} GB`,
        unit_price: storage.pack_price,
        discount_pct: 0,
        vat_rate: DEFAULT_VAT_RATE,
      } as InvoiceInput['items'][number])
    if (modulesPrice)
      items.push({
        name: fillPeriod(
          `Dodatkowe moduły MiSK (${extraModules.map(k => moduleLabel(k as ModuleKey)).join(', ')}) – {okres}`,
          `${month}-15`,
        ),
        quantity: 1,
        unit: 'mies.',
        unit_price: modulesPrice,
        discount_pct: 0,
        vat_rate: DEFAULT_VAT_RATE,
      } as InvoiceInput['items'][number])
    const perItem = (name: string, quantity: number, unit_price: number) => {
      if (quantity > 0 && unit_price > 0)
        items.push({
          name: fillPeriod(`${name} – {okres}`, `${month}-15`),
          quantity,
          unit: 'szt.',
          unit_price,
          discount_pct: 0,
          vat_rate: DEFAULT_VAT_RATE,
        } as InvoiceInput['items'][number])
    }
    if (wa) {
      perItem(`Wiadomości WhatsApp od MiSKi (ponad ${wa.included} w pakiecie)`, wa.over, storage.wa_price)
      perItem('Wiadomości marketingowe WhatsApp', wa.marketing, storage.wa_marketing_price)
    }
    if (asked) perItem(`Pytania do MiSKi (ponad ${asked.included} w pakiecie)`, asked.over, storage.question_price)
    if (docs) perItem(`Dokumenty (ponad ${docs.included} w pakiecie)`, docs.over, storage.doc_price)
    if (photos) perItem(`Zdjęcia (ponad ${photos.included} w pakiecie)`, photos.over, storage.photo_price)
    const total = round2(
      (packageDue ? charge.amount : 0) +
        modulesPrice +
        [gb, wa, asked, docs, photos].reduce((sum, x) => sum + (x?.amount ?? 0), 0),
    )
    const input: InvoiceInput = {
      company_id: seller.id,
      kind: 'VAT',
      issue_date: issueDate,
      sale_date: saleDate,
      due_date: addDays(issueDate, 14),
      payment_method: 'transfer',
      payment_status: 'unpaid',
      paid_amount: 0,
      bank_account_id: accRes.data?.[0]?.id ?? null,
      currency: 'UAH',
      calc_from: 'net',
      buyer_id_type: 'NIP',
      buyer_nip: buyer.nip,
      buyer_name: buyer.name,
      buyer_address: buyer.street || buyer.address || null,
      buyer_postal_code: buyer.postal_code,
      buyer_city: buyer.city,
      buyer_country: 'UA',
      items,
    } as InvoiceInput
    const built = buildInvoice(input, false)
    if ('errors' in built) {
      result.skipped.push({ company: name, reason: built.errors.join('; ') })
      continue
    }
    // Szkic, pozycje, znacznik miesiąca i odliczenia w jednej transakcji (migracja 487): awaria nie zostawia połowy
    const { data: createdId, error } = await db.rpc('misk_create_package_invoice', {
      p_invoice: { ...built.row, status: 'draft', created_by: userId, created_via: 'misk_packages' },
      p_items: built.items,
      p_marker: {
        company_id: companyId,
        month,
        amount_net: total,
        created_by: userId,
        // Z czego wyszła kwota: późniejsza zmiana cennika, rabatu albo pakietu nie zaciera rozliczenia
        ...(packageDue && cp && pkg
          ? {
              package_code: cp.package_code,
              billing_period: cp.billing_period,
              period_from: charge.period_from,
              period_to: charge.period_to,
              snapshot: { ...charge, price_from: pkg.price_from, price_override: cp.price_override, promotion: promo },
            }
          : {}),
      },
      p_lines: referral.lines.map(l => ({
        kind: l.kind,
        code_id: l.codeId,
        amount_net: l.amountNet,
        currency: l.currency,
      })),
      p_replace: replaced,
    })
    if (error || !createdId) {
      // Bez błędu i bez szkicu = równoległe „Przygotuj” było pierwsze
      result.skipped.push({ company: name, reason: error?.message ?? 'faktura za ten miesiąc już przygotowana' })
      continue
    }
    const notes = [
      replaced ? 'poprzednia faktura za ten miesiąc jest anulowana albo skorygowana do zera' : '',
      packageDue && paidYear
        ? `firma ma opłacony rok innego pakietu do ${paidYear.period_to} – sprawdź, czy odliczyć niewykorzystaną część`
        : '',
    ].filter(Boolean)
    result.created.push({
      company: name,
      amount: round2(total - referral.deducted),
      ...(notes.length ? { note: notes.join('; ') } : {}),
    })
  }
  return result
}

/** Pakiet firmy z punktu widzenia samej firmy (Ustawienia → „Pakiet MiSK”): bez danych innych firm. */
export async function companyPackageView(companyId: string) {
  const db = createServiceRoleClient()
  const today = new Date().toISOString().slice(0, 10)
  const storage = await getStorageBilling()
  const [packages, { data: cp }, { data: promo }, { data: company }, usedBytes, sent, asked, files] = await Promise.all(
    [
      listPackages(),
      db
        .from('misk_company_packages')
        .select('package_code, price_override, discount_pct, billing_period, office_pays, since, note')
        .eq('company_id', companyId)
        .maybeSingle(),
      db
        .from('misk_company_promotions')
        .select('code, free_until, discount_pct, discount_until')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      db.from('companies').select('created_at').eq('id', companyId).maybeSingle(),
      storage.enabled ? storageBytes(companyId, periodOf(today.slice(0, 7))) : null,
      storage.enabled ? countOutgoing(companyId, periodOf(today.slice(0, 7))) : null,
      storage.enabled ? countQuestions(companyId, periodOf(today.slice(0, 7))) : null,
      storage.enabled ? countFiles(companyId, periodOf(today.slice(0, 7))) : null,
    ],
  )
  const promotion: CompanyPromotion | null = withFreeTrial(
    promo
      ? {
          code: String(promo.code),
          free_until: promo.free_until ?? null,
          discount_pct: Number(promo.discount_pct) || 0,
          discount_until: promo.discount_until ?? null,
        }
      : null,
    (company?.created_at as string | null) ?? null,
  )
  // Biuro rachunkowe: wszystko w cenie opłaty 11%, bez wyboru pakietu, okresu próbnego i rabatu (od 28.12.2026)
  const office = (await officeCompanyIds(db, [companyId])).has(companyId)
  if (office)
    return {
      today,
      office,
      office_client_discount: 0,
      current: { code: TRIAL_PACKAGE, trial_until: null, chosen: null, chosen_since: null },
      billing_period: 'month' as const,
      office_pays: false,
      price_override: null,
      promotion: null,
      packages: packages.filter(p => p.active),
      storage: null,
      whatsapp: null,
      counts: null,
    }
  const officeClient = (await officeClientIds(db, [companyId])).has(companyId)
  const current = effectivePackage(today, cp ? { package_code: cp.package_code, since: cp.since } : null, promotion)
  const limits = packages.find(p => p.code === current.code)
  return {
    today,
    office,
    office_client_discount: officeClient ? OFFICE_CLIENT_DISCOUNT : 0,
    current,
    billing_period: cp?.billing_period === 'year' ? 'year' : 'month',
    office_pays: cp?.office_pays === true,
    price_override: cp?.price_override == null ? null : Number(cp.price_override),
    promotion: officeClient ? officeClientPromotion(promotion) : promotion,
    packages: packages.filter(p => p.active),
    // Limity pokazujemy firmie dopiero po włączeniu dopłat (z wyprzedzeniem, przed pierwszym miesiącem)
    storage:
      usedBytes === null
        ? null
        : {
            ...storageCharge(usedBytes, limits?.included_gb ?? 0, storage),
            from_month: storage.from_month,
            pack_gb: storage.pack_gb,
            pack_price: storage.pack_price,
          },
    whatsapp:
      sent === null
        ? null
        : {
            ...whatsappCharge(sent, limits?.included_wa ?? 0, storage),
            price: storage.wa_price,
            marketing_price: storage.wa_marketing_price,
          },
    // Pozycje liczone na sztuki: ten sam wygląd na ekranie
    counts:
      asked === null || files === null
        ? null
        : {
            questions: {
              ...countCharge(asked, limits?.included_questions ?? 0, storage.question_price),
              price: storage.question_price,
            },
            docs: {
              ...countCharge(files.docs, limits?.included_docs ?? 0, storage.doc_price),
              price: storage.doc_price,
            },
            photos: {
              ...countCharge(files.photos, limits?.included_photos ?? 0, storage.photo_price),
              price: storage.photo_price,
            },
          },
  }
}

/**
 * Firma sama wybiera pakiet (Właściciel/Administrator). Zaczyna obowiązywać po okresie próbnym albo od dziś.
 * Cena indywidualna, rabat i „biuro płaci” ustawione przez obsługę programu zostają.
 */
export async function chooseCompanyPackage(
  companyId: string,
  raw: Record<string, unknown>,
  userId: string,
): Promise<{ error?: string; since?: string }> {
  const view = await companyPackageView(companyId)
  if (view.office) return { error: 'Biuro rachunkowe nie wybiera pakietu: ma wszystko w cenie opłaty 11%' }
  const code = String(raw.package_code ?? '')
  if (!view.packages.some(p => p.code === code)) return { error: 'Wybierz pakiet z listy' }
  const since =
    view.current.trial_until && view.current.trial_until > view.today ? view.current.trial_until : view.today
  const change = { package_code: code, billing_period: BILLING_PERIOD, since }
  const { error } = await createServiceRoleClient().rpc('misk_set_company_package', {
    p_row: { company_id: companyId, ...change },
    p_change: { ...change, by_company: true },
    p_user: userId,
  })
  if (error) return { error: error.message }
  return { since }
}
