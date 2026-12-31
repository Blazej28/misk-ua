import { randomUUID } from 'node:crypto'
import { APP_TIME_ZONE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAll, allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { billingCompany } from '@/lib/billing/seller'
import {
  buildInvoice,
  issueInvoice,
  LOCKED_KSEF_STATUSES,
  saveItems,
  sellerSnapshot,
  type InvoiceInput,
} from '@/lib/invoicing/invoice-service'
import {
  cleanNipDigits,
  COMMISSION_KINDS,
  commissionAmount,
  commissionPlan,
  homeNet,
  officeFeeDueDate,
  officePromotionFor,
  officeRate,
  parseOfficeCommissionSettings,
  type OfficePromotion,
  round2,
  DEFAULT_OFFICE_COMMISSION,
  type OfficeCommissionSettings,
} from './core'
import { OC_DEFAULT_VAT, OC_HOME_CURRENCY, OC_TEXTS, OC_UNIT } from './texts'
import { addDaysIso } from '@/lib/utils'
import { safeErrorText } from '@/lib/security/safe-error'
import { companyCredit, recordInvoiceLines } from '@/lib/referral-program/server'
import { REF_TEXTS } from '@/lib/referral-program/texts'
import { officeCreditAmount } from './core'
import { officeLinks } from '@/lib/service-panel/core'
import { MISK_PLATFORM_COMPANY_ID } from '@/lib/platform/misk-company'
import { CORRECTION_KINDS, isCorrectionKind } from '@/lib/invoicing/kinds'

/**
 * Prowizja MiSK od faktur biur (tabele office_commission_offices, office_commissions; migracja 224).
 * Wywołania: po wystawieniu faktury (issueInvoice), po anulowaniu (trasa cancel), codzienny cron (zaległe i ponowienia).
 */

export const OC_SETTINGS_KEY = 'office_commission'

/**
 * Weryfikacja biur (migracja 433): 'pending' – do weryfikacji, 'verified' – biuro rachunkowe obsługujące cudze firmy
 * (płaci prowizję), 'own_accountant' – firma z własną księgową / właściciel sam oznaczył się jako księgowa (klient,
 * bez prowizji), 'rejected' – nie jest biurem.
 */
export const OFFICE_STATUSES = ['pending', 'verified', 'own_accountant', 'rejected'] as const
export type OfficeStatus = (typeof OFFICE_STATUSES)[number]
export const OFFICE_VERIFIED: OfficeStatus = 'verified'
const OFFICE_ROLES = ['company_owner', 'company_admin']
const CLIENT_ROLES = ['accountant', 'accountant_admin']

type Db = ReturnType<typeof createServiceRoleClient>
const DEFAULTS: OfficeCommissionSettings = { ...DEFAULT_OFFICE_COMMISSION, vatRate: OC_DEFAULT_VAT }

const todayWarsaw = () => new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(new Date())

/** strict – awaria odczytu to wyjątek (naliczanie); bez tego ustawienia domyślne (cennik na stronie). */
export async function getOfficeCommissionSettings(db: Db = createServiceRoleClient(), strict = false) {
  const { data, error } = await db.from('system_settings').select('value').eq('key', OC_SETTINGS_KEY).maybeSingle()
  if (error && strict) throw new Error(error.message)
  return parseOfficeCommissionSettings(data?.value ?? null, DEFAULTS)
}

export async function saveOfficeCommissionSettings(s: OfficeCommissionSettings) {
  const { error } = await createServiceRoleClient()
    .from('system_settings')
    .upsert(
      { key: OC_SETTINGS_KEY, value: JSON.stringify(s), updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    )
  return error?.message ?? null
}

const PROMO_COLS = 'company_id, registered_at, promo_pct, promo_until, target_pct'

/** Zapis promocji biura (misk_office_promotions, migracja 433) albo null; strict – awaria odczytu to wyjątek. */
export async function getOfficePromotion(db: Db, companyId: string, strict = false): Promise<OfficePromotion | null> {
  const { data, error } = await db
    .from('misk_office_promotions')
    .select(PROMO_COLS)
    .eq('company_id', companyId)
    .maybeSingle()
  if (error && strict) throw new Error(error.message)
  if (error || !data) return null
  return {
    registered_at: String(data.registered_at),
    promo_pct: Number(data.promo_pct),
    promo_until: String(data.promo_until).slice(0, 10),
    target_pct: Number(data.target_pct),
  }
}

/**
 * Zapisuje promocję biura, jeśli biuro się na nią łapie (rejestracja do końca naboru) i nie ma jeszcze zapisu.
 * registeredAtMs – chwila rejestracji (przy rejestracji: teraz; dla biur już w MiSK: data utworzenia firmy).
 */
export async function ensureOfficePromotion(
  db: Db,
  companyId: string,
  registeredAtMs: number,
  settings?: OfficeCommissionSettings,
): Promise<OfficePromotion | null> {
  const s = settings ?? (await getOfficeCommissionSettings(db))
  const promo = officePromotionFor(registeredAtMs, s)
  if (!promo) return null
  const { error } = await db.from('misk_office_promotions').upsert(
    {
      company_id: companyId,
      ...promo,
      note: `Rejestracja biura do ${s.promoRegisterUntil}: ${s.promoMonths} mies. po ${s.promoPct}%, potem ${s.pct}%`,
    },
    { onConflict: 'company_id', ignoreDuplicates: true },
  )
  if (error) console.error('[office-commission] zapis promocji biura:', error.message)
  return error ? null : await getOfficePromotion(db, companyId)
}

/** Promocja dla biur bez zapisu (biuro wykryte później niż przy rejestracji) – według daty utworzenia firmy. */
async function ensureOfficePromotions(db: Db, companyIds: string[], settings: OfficeCommissionSettings) {
  if (!companyIds.length) return
  const { data: have } = await db.from('misk_office_promotions').select('company_id').in('company_id', companyIds)
  const done = new Set((have ?? []).map(r => String(r.company_id)))
  const missing = companyIds.filter(id => !done.has(id))
  if (!missing.length) return
  const { data: comps } = await db.from('companies').select('id, created_at, is_demo, deleted_at').in('id', missing)
  for (const c of comps ?? []) {
    if (c.is_demo || c.deleted_at || !c.created_at) continue
    await ensureOfficePromotion(db, String(c.id), Date.parse(String(c.created_at)), settings)
  }
}

/**
 * Podpowiedź do weryfikacji: ile firm „klientów” biura to firmy samej osoby z biura (jest w nich Właścicielem lub
 * Administratorem – czyli prowadzi księgi sobie), a ile to cudze firmy.
 */
async function officeSignals(db: Db, officeId: string) {
  const clients = await officeClients(db, officeId)
  const clientIds = [...clients.values()].map(c => c.id)
  if (!clientIds.length) return { ownClients: 0, foreignClients: 0 }
  const { data: staff } = await db
    .from('company_users')
    .select('user_id')
    .eq('company_id', officeId)
    .in('role', OFFICE_ROLES)
  const staffIds = [...new Set((staff ?? []).map(s => String(s.user_id)))]
  const { data: owned } = staffIds.length
    ? await db
        .from('company_users')
        .select('company_id')
        .in('user_id', staffIds)
        .in('company_id', clientIds)
        .in('role', ['company_owner', 'company_admin'])
    : { data: [] as { company_id: string }[] }
  const own = new Set((owned ?? []).map(r => String(r.company_id)))
  return { ownClients: own.size, foreignClients: clientIds.length - own.size }
}

/**
 * Klienci biura w aplikacji: firmy, w których Właściciel/Administrator biura ma rolę księgowej (bez samego biura).
 * Awaria odczytu to wyjątek, nie „brak klientów”.
 */
export async function officeClients(db: Db, officeId: string) {
  const staff = await must(
    db.from('company_users').select('user_id').eq('company_id', officeId).in('role', OFFICE_ROLES),
  )
  const userIds = [...new Set((staff ?? []).map(s => String(s.user_id)))]
  const out = new Map<string, { id: string; name: string }>()
  if (!userIds.length) return out
  const cu = await fetchAll<{ company_id: string }>((from, to) =>
    db
      .from('company_users')
      .select('company_id')
      .in('user_id', userIds)
      .in('role', CLIENT_ROLES)
      .order('company_id')
      .order('id')
      .range(from, to),
  )
  const ids = [...new Set(cu.map(r => String(r.company_id)))].filter(id => id !== officeId)
  for (const part of chunks(ids)) {
    const comps = await must(db.from('companies').select('id, name, nip, deleted_at').in('id', part))
    for (const c of comps ?? []) {
      const nip = cleanNipDigits(c.nip)
      if (nip && !c.deleted_at && !out.has(nip)) out.set(nip, { id: String(c.id), name: String(c.name ?? '') })
    }
  }
  return out
}

export interface SourceInvoice {
  id: string
  company_id: string
  kind: string
  status: string
  number: string | null
  issue_date: string | null
  net_total: number | string | null
  currency: string | null
  exchange_rate: number | string | null
  buyer_nip: string | null
  buyer_name: string | null
  corrected_invoice_id: string | null
  corrected_ksef_number: string | null
}

interface CommissionRow {
  id: string
  office_company_id: string
  client_company_id: string | null
  source_invoice_id: string
  source_number: string | null
  base_net: number | string
  amount: number | string
  pct: number | string
  vat_rate: string | null
  source_currency: string | null
  exchange_rate: number | string | null
  zero_reason: string | null
  planned_invoice_id: string | null
  commission_invoice_id: string | null
  corrects_commission_id: string | null
  reason: string
  status: string
  error?: string | null
  created_at: string
}

export const LEGACY_UNMATCHED =
  'Naliczanie przerwane przed 22.12.2026, bez zapisanego numeru technicznego faktury. Sprawdź, czy faktura za tę opłatę istnieje, i rozlicz ją ręcznie – program jej nie ponowi.'

/** Przerwany wiersz bez żadnego UUID faktury (nowe wiersze „w toku” zawsze go mają). */
const isLegacyUnmatched = (r: CommissionRow) =>
  !r.planned_invoice_id &&
  !r.commission_invoice_id &&
  (r.status === 'pending' ||
    r.status === 'draft' ||
    (r.status === 'error' && /^(Przerwan|Naliczanie przerwane)/.test(r.error ?? '')))

type Outcome = { status: string; error?: string }
/** closed – przebieg zapisał wiersz w rejestrze i go zamknął: mogą ruszyć korekty czekające na tę fakturę. */
type Step = Outcome & { closed?: boolean; rootSource?: string }

export const SOURCE_COLS =
  'id, company_id, kind, status, number, issue_date, net_total, currency, exchange_rate, buyer_nip, buyer_name, corrected_invoice_id, corrected_ksef_number'

const RATE_ERROR = 'Faktura w walucie obcej bez kursu – uzupełnij kurs na fakturze, opłata naliczy się sama'

/** Wynik odczytu albo wyjątek: awaria bazy nie może udawać „brak opłaty” ani innej stawki. */
export async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data
}

async function commissionRow(db: Db, filter: { id: string } | { source: string; reason: string }) {
  const q = db.from('office_commissions').select('*')
  return (await must(
    ('id' in filter
      ? q.eq('id', filter.id)
      : q.eq('source_invoice_id', filter.source).eq('reason', filter.reason)
    ).maybeSingle(),
  )) as CommissionRow | null
}

/** Zapis wyniku w wierszu rejestru; nieudany zapis to wyjątek (wiersz zostaje „w toku” i domknie go uzgodnienie). */
async function updateRow(db: Db, id: string, patch: Record<string, unknown>) {
  await must(
    db
      .from('office_commissions')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id'),
  )
}

/** Opłata wynikająca z wiersza bez dolnej granicy 0 (stawka i podstawa z chwili naliczenia). */
const rawAmount = (r: Pick<CommissionRow, 'base_net' | 'pct'>) => commissionAmount(Number(r.base_net), Number(r.pct))
/** Wiersz, który liczy się do salda: wystawiony albo pominięty tylko dlatego, że opłata była już na zerze. */
const counts = (r: Pick<CommissionRow, 'status' | 'zero_reason'>) =>
  r.status === 'issued' || (r.status === 'skipped' && r.zero_reason === 'floor')

/** Opłata za fakturę pierwotną razem z jej korektami i anulowaniami. */
async function rootFamily(db: Db, rootId: string) {
  return ((await must(
    db.from('office_commissions').select('*').or(`id.eq.${rootId},corrects_commission_id.eq.${rootId}`),
  )) ?? []) as CommissionRow[]
}
const issuedSum = (rows: CommissionRow[]) =>
  round2(rows.filter(r => r.status === 'issued').reduce((s, r) => s + Number(r.amount), 0))

/** Pozycja i dane nabywcy (biura) na fakturze prowizyjnej. */
async function officeBuyer(officeId: string) {
  const s = await sellerSnapshot(officeId)
  return {
    buyer_id_type: 'NIP' as const,
    buyer_nip: s.nip || null,
    buyer_name: s.name,
    buyer_address: s.address,
    buyer_postal_code: s.postal_code,
    buyer_city: s.city,
    buyer_country: s.country || 'UA',
    buyer_email: s.email,
  }
}

const line = (name: string, amount: number, vatRate: string, isBefore = false) => ({
  name,
  unit: OC_UNIT,
  quantity: 1,
  unit_price: amount,
  vat_rate: vatRate,
  is_before: isBefore,
})

/**
 * Nowy wiersz rejestru. „W toku” od razu dostaje UUID przyszłej faktury MiSK (planned_invoice_id), więc po przerwaniu
 * wiadomo dokładnie, której faktury szukać. Do jednej faktury pierwotnej może być otwarta tylko jedna korekta naraz
 * (unikalny indeks w bazie, migracja z planned_invoice_id) – druga czeka, aż pierwsza się zamknie.
 */
async function openRow(db: Db, values: Record<string, unknown>): Promise<{ row: CommissionRow } | { step: Step }> {
  const { data, error } = await db
    .from('office_commissions')
    .insert({
      currency: OC_HOME_CURRENCY,
      ...values,
      planned_invoice_id: values.status === 'pending' ? randomUUID() : null,
    })
    .select('*')
    .single()
  if (!error) return { row: data as CommissionRow }
  if (!/duplicate|unique/i.test(error.message))
    return { step: { status: 'error', error: safeErrorText(error.message) } }
  const same = await commissionRow(db, {
    source: String(values.source_invoice_id),
    reason: String(values.reason),
  })
  return { step: { status: same ? 'exists' : 'waiting_correction' } }
}

/** Usuwa nieudany wiersz przed ponowieniem; false = przejął go inny przebieg. */
async function dropFailedRow(db: Db, id: string) {
  const gone = await must(db.from('office_commissions').delete().eq('id', id).eq('status', 'error').select('id'))
  return !!gone?.length
}

/** Wystawia fakturę MiSK (VAT albo korektę) o UUID zapisanym w wierszu i zapisuje wynik w wierszu prowizji. */
async function issueCommissionInvoice(
  db: Db,
  row: CommissionRow,
  sellerId: string,
  vatRate: string,
  items: InvoiceInput['items'],
  extra: Partial<InvoiceInput> = {},
): Promise<Outcome> {
  const officeId = row.office_company_id
  const invoiceId = String(row.planned_invoice_id)
  const today = todayWarsaw()
  // Program polecający: saldo prowizji z linku biura zmniejsza nową fakturę za 11% (najwyżej do zera; korekty osobno)
  let credit: { codeId: string; amount: number } | null = null
  if (!extra.kind) {
    try {
      const cc = await companyCredit(officeId, db)
      const amount = cc ? officeCreditAmount(items, cc.balance) : 0
      if (cc && amount > 0) credit = { codeId: cc.codeId, amount }
    } catch (e) {
      console.error('[office-commission] program polecający:', (e as Error).message)
    }
  }
  if (credit) items = [...items, line(REF_TEXTS.creditLine, -credit.amount, vatRate)]
  const input: InvoiceInput = {
    company_id: sellerId,
    kind: 'VAT',
    issue_date: today,
    sale_date: today,
    due_date: officeFeeDueDate(today),
    payment_method: 'transfer',
    payment_status: 'unpaid',
    currency: OC_HOME_CURRENCY,
    calc_from: 'net',
    notes: OC_TEXTS.notes,
    ...(await officeBuyer(officeId)),
    ...extra,
    items: items.map(i => ({ ...i, vat_rate: i.vat_rate || vatRate })),
  }
  const built = buildInvoice(input, true)
  const fail = async (msg: string, status = 'error', draftId: string | null = null): Promise<Outcome> => {
    await updateRow(db, row.id, { status, error: msg.slice(0, 500), commission_invoice_id: draftId })
    return { status: 'error', error: msg }
  }
  if ('errors' in built) return fail(built.errors.join('; '))
  const { error } = await db
    .from('sales_invoices')
    .insert({ ...built.row, id: invoiceId, status: 'draft', created_by: 'office-commission' })
  // Błąd odpowiedzi nie znaczy, że zapis nie wszedł – rozstrzyga odczyt po UUID
  if (error && !(await commissionInvoice(db, invoiceId))) return fail(error.message)
  // Odliczenie przed pozycjami: szkic z pozycjami ma już zawsze zapisane odliczenie z salda biura
  if (credit)
    await recordInvoiceLines(invoiceId, [
      { kind: 'credit', codeId: credit.codeId, amountNet: credit.amount, currency: OC_HOME_CURRENCY },
    ])
  const itemsErr = await saveItems(invoiceId, built.items)
  if (itemsErr) {
    await must(db.from('sales_invoices').delete().eq('id', invoiceId).eq('status', 'draft').select('id'))
    return fail(itemsErr)
  }
  const r = await issueInvoice(invoiceId, 'office-commission')
  if ('error' in r && (await commissionInvoice(db, invoiceId))?.status !== 'issued')
    return fail(`Utworzono szkic, nie wystawiono: ${r.error}`, 'draft', invoiceId)
  await updateRow(db, row.id, { status: 'issued', error: null, commission_invoice_id: invoiceId })
  return { status: 'issued' }
}

async function commissionInvoice(db: Db, id: string) {
  return (await must(
    db.from('sales_invoices').select('id, company_id, number, ksef_status, status').eq('id', id).maybeSingle(),
  )) as { id: string; company_id: string; number: string | null; ksef_status: string | null; status: string } | null
}

/**
 * Odliczenie prowizji z programu polecającego na fakturze pierwotnej: gdy opłata po korekcie spada poniżej odliczenia,
 * odliczenie maleje, a różnica wraca do salda biura. Liczone z rejestru, więc można powtarzać.
 */
async function releaseReferralCredit(db: Db, rootId: string) {
  const family = await rootFamily(db, rootId)
  const invoiceId = family.find(r => r.id === rootId)?.commission_invoice_id
  if (!invoiceId) return
  const credit = await must(
    db
      .from('referral_invoice_lines')
      .select('amount_net')
      .eq('invoice_id', invoiceId)
      .eq('kind', 'credit')
      .maybeSingle(),
  )
  const left = Math.max(0, issuedSum(family))
  if (!credit || Number(credit.amount_net) <= left) return
  await must(
    db
      .from('referral_invoice_lines')
      .update({ amount_net: left })
      .eq('invoice_id', invoiceId)
      .eq('kind', 'credit')
      .select('invoice_id'),
  )
}

/**
 * Korekta faktury prowizyjnej (KOR) albo jej anulowanie, gdy nie poszła jeszcze do KSeF i nie ma korekt.
 * Kwota „po” = suma opłat z rejestru (najmniej 0), więc wynik nie zależy od kolejności korekt. Stawka VAT i firma
 * wystawiająca – jak na fakturze pierwotnej.
 */
async function correctCommission(
  db: Db,
  row: CommissionRow,
  root: CommissionRow,
  vatRate: string,
  allowCancel: boolean,
): Promise<Outcome> {
  const fail = async (msg: string): Promise<Outcome> => {
    await updateRow(db, row.id, { status: 'error', error: msg })
    return { status: 'error', error: msg }
  }
  const family = (await rootFamily(db, root.id)).filter(r => r.id !== row.id)
  const before = Math.max(0, issuedSum(family))
  const after = round2(Math.max(0, family.filter(counts).reduce((s, r) => s + rawAmount(r), 0) + rawAmount(row)))
  if (before === after) {
    await updateRow(db, row.id, {
      status: 'skipped',
      amount: 0,
      error: null,
      zero_reason: rawAmount(row) === 0 ? 'base_zero' : 'floor',
    })
    return { status: 'zero' }
  }
  const target = root.commission_invoice_id ? await commissionInvoice(db, root.commission_invoice_id) : null
  if (!target) return fail('Nie znaleziono faktury za opłatę do korekty')
  await updateRow(db, row.id, { amount: round2(after - before) })
  // Anulowanie faktury biura: faktura prowizyjna jeszcze poza KSeF i bez korekt – anulujemy ją zamiast korygować
  const untouched = !family.some(r => r.id !== root.id && r.status === 'issued')
  if (allowCancel && after === 0 && untouched && !LOCKED_KSEF_STATUSES.includes(String(target.ksef_status ?? ''))) {
    if (target.status !== 'cancelled') {
      // Warunek w zapisie: faktura mogła w tej chwili pójść do KSeF – wtedy ponowienie wystawi korektę
      const done = await must(
        db
          .from('sales_invoices')
          .update({ status: 'cancelled', updated_at: new Date().toISOString() })
          .eq('id', target.id)
          .not('ksef_status', 'in', `(${LOCKED_KSEF_STATUSES.join(',')})`)
          .select('id'),
      )
      if (!done?.length) return fail('Faktura za opłatę właśnie trafia do KSeF – ponowienie wystawi korektę')
      await import('@/lib/invoicing/misk-delivery').then(m => m.withdrawSalesInvoiceQuietly(target.id)).catch(() => {})
    }
    await updateRow(db, row.id, { status: 'issued', error: null, commission_invoice_id: target.id })
    return { status: 'issued' }
  }
  if (target.status === 'cancelled')
    return fail(`Faktura za opłatę ${target.number ?? ''} jest anulowana – rozlicz tę zmianę ręcznie`)
  const name = OC_TEXTS.correctionLine(String(target.number ?? ''))
  // Odliczenie z programu polecającego przepisujemy z faktury pierwotnej do korekty (najwyżej do kwoty opłaty)
  const creditRow = await must(
    db
      .from('referral_invoice_lines')
      .select('amount_net')
      .eq('invoice_id', target.id)
      .eq('kind', 'credit')
      .maybeSingle(),
  )
  const creditBefore = creditRow ? round2(Number(creditRow.amount_net) || 0) : 0
  const creditAfter = Math.min(creditBefore, after)
  const items = [line(name, before, vatRate, true), line(name, after, vatRate)]
  if (creditBefore > 0) items.splice(1, 0, line(REF_TEXTS.creditLine, -creditBefore, vatRate, true))
  if (creditBefore > 0 && creditAfter > 0) items.push(line(REF_TEXTS.creditLine, -creditAfter, vatRate))
  const res = await issueCommissionInvoice(db, row, String(target.company_id), vatRate, items, {
    kind: 'KOR',
    corrected_invoice_id: String(target.id),
    correction_type: 'amount',
    correction_reason: OC_TEXTS.correctionReason(String(row.source_number ?? '')),
  })
  if (res.status === 'issued') await releaseReferralCredit(db, root.id)
  return res
}

/** Faktura pierwotna (nie korekta) na początku łańcucha korekt albo null, gdy nie ma jej w MiSK. */
export async function rootSourceOf(db: Db, inv: SourceInvoice): Promise<SourceInvoice | null> {
  let cur = inv
  for (let i = 0; i < 100; i++) {
    const q = db.from('sales_invoices').select(SOURCE_COLS).eq('company_id', inv.company_id)
    if (!cur.corrected_invoice_id && !cur.corrected_ksef_number) return null
    const parent = (await must(
      (cur.corrected_invoice_id
        ? q.eq('id', cur.corrected_invoice_id)
        : q.eq('ksef_number', cur.corrected_ksef_number!).limit(1)
      ).maybeSingle(),
    )) as SourceInvoice | null
    if (!parent || !isCorrectionKind(parent.kind)) return parent
    cur = parent
  }
  return null
}

/** Czy wolno teraz naliczać biuru nowe obciążenia (odwrócenia i korekty w dół tego nie sprawdzają). */
async function chargingBlock(db: Db, inv: SourceInvoice, settings: OfficeCommissionSettings) {
  if (!settings.enabled) return { block: 'disabled', office: null }
  if (String(inv.issue_date ?? '') < settings.startDate) return { block: 'before_start', office: null }
  const office = await must(
    db
      .from('office_commission_offices')
      .select('company_id, enabled, pct, status')
      .eq('company_id', inv.company_id)
      .maybeSingle(),
  )
  if (!office?.enabled) return { block: 'office_off', office }
  // Prowizja tylko dla biur zweryfikowanych przez MiSK (nie dla firm z własną księgową ani biur do weryfikacji)
  if (office.status !== OFFICE_VERIFIED) return { block: 'office_not_verified', office }
  return { block: null, office }
}

const sourceSnapshot = (inv: SourceInvoice) => ({
  source_invoice_id: inv.id,
  source_number: inv.number,
  source_currency: String(inv.currency || OC_HOME_CURRENCY).toUpperCase(),
  exchange_rate: Number(inv.exchange_rate) || null,
  reason: 'invoice',
})

/** Prowizja od nowej faktury biura. */
async function chargeInvoice(db: Db, inv: SourceInvoice, failedRowId: string | null): Promise<Step> {
  const settings = await getOfficeCommissionSettings(db, true)
  const { block, office } = await chargingBlock(db, inv, settings)
  if (block || !office) return { status: block ?? 'office_off' }
  const seller = await billingCompany()
  if (!seller || String(seller.id) === String(inv.company_id)) return { status: 'not_applicable' }
  const client = (await officeClients(db, String(inv.company_id))).get(cleanNipDigits(inv.buyer_nip))
  if (!client) return { status: 'not_client' }
  // Stawka według daty wystawienia: indywidualny procent biura, promocja biura, stawka docelowa
  const { pct } = officeRate({
    issueDate: String(inv.issue_date ?? ''),
    officePct: office.pct === null || office.pct === undefined ? null : Number(office.pct),
    promo: await getOfficePromotion(db, String(inv.company_id), true),
    defaultPct: settings.pct,
  })
  const base = homeNet(inv, OC_HOME_CURRENCY)
  const known = Number.isFinite(base)
  const plan = commissionPlan({ kind: inv.kind, status: inv.status, baseNet: base, pct })
  if (plan && plan.delta < 0) return { status: 'no_commission_to_correct' }
  if (failedRowId && !(await dropFailedRow(db, failedRowId))) return { status: 'exists' }
  const opened = await openRow(db, {
    ...sourceSnapshot(inv),
    office_company_id: inv.company_id,
    client_company_id: client.id,
    base_net: known ? base : 0,
    pct,
    vat_rate: settings.vatRate,
    amount: plan?.delta ?? 0,
    // Zero też zostawia ślad: stawka i powód są potrzebne, gdy przyjdzie korekta tej faktury
    status: !known ? 'error' : plan ? 'pending' : 'skipped',
    error: known ? null : RATE_ERROR,
    zero_reason: !known || plan ? null : pct <= 0 ? 'rate_zero' : 'base_zero',
  })
  if ('step' in opened) return opened.step
  if (!known) return { status: 'error', error: RATE_ERROR }
  const done = { closed: true, rootSource: inv.id }
  if (!plan) return { status: 'zero', ...done }
  const res = await issueCommissionInvoice(db, opened.row, String(seller.id), settings.vatRate, [
    line(OC_TEXTS.line(pct, String(inv.number ?? ''), client.name), plan.delta, settings.vatRate),
  ])
  return { ...res, ...done }
}

/**
 * Korekta faktury biura: zmienia opłatę według zapisu faktury pierwotnej (stawka, VAT, klient), a nie bieżących
 * ustawień. Bez zamkniętej opłaty za fakturę pierwotną korekta czeka – naliczy ją przebieg, który tę opłatę zamknie,
 * albo cron. Wyłączenie opłaty, biura albo koniec współpracy z klientem blokują tylko korekty w górę.
 */
async function chargeCorrection(db: Db, inv: SourceInvoice, failedRowId: string | null): Promise<Step> {
  const source = await rootSourceOf(db, inv)
  if (!source) return { status: 'no_commission_to_correct' }
  const root = await commissionRow(db, { source: source.id, reason: 'invoice' })
  if (!root || !['issued', 'skipped'].includes(root.status)) return { status: 'waiting_root' }
  const snapshot = sourceSnapshot(inv)
  // Korekta w walucie bez kursu: kurs z faktury pierwotnej
  if (!snapshot.exchange_rate && snapshot.source_currency === root.source_currency)
    snapshot.exchange_rate = Number(root.exchange_rate) || null
  const base = homeNet({ ...inv, exchange_rate: snapshot.exchange_rate }, OC_HOME_CURRENCY)
  const known = Number.isFinite(base)
  const pct = Number(root.pct)
  const settings = await getOfficeCommissionSettings(db, true)
  if (known && commissionAmount(base, pct) > 0) {
    const { block } = await chargingBlock(db, inv, settings)
    if (block) return { status: block }
  }
  if (failedRowId && !(await dropFailedRow(db, failedRowId))) return { status: 'exists' }
  const vatRate = root.vat_rate || settings.vatRate
  const rootZero = root.status === 'skipped'
  // Faktura pierwotna na 0 zł podniesiona korektą: nie ma faktury MiSK, którą można skorygować
  const manual = known && rootZero && root.zero_reason === 'base_zero' && commissionAmount(base, pct) > 0
  const error = !known
    ? RATE_ERROR
    : manual
      ? 'Faktura pierwotna była na 0 zł, więc nie ma faktury za opłatę do korekty – wystaw opłatę ręcznie'
      : null
  const opened = await openRow(db, {
    ...snapshot,
    office_company_id: root.office_company_id,
    client_company_id: root.client_company_id,
    base_net: known ? base : 0,
    pct,
    vat_rate: vatRate,
    amount: 0,
    corrects_commission_id: root.id,
    status: error ? 'error' : rootZero ? 'skipped' : 'pending',
    error,
    zero_reason: !error && rootZero ? 'root_zero' : null,
  })
  if ('step' in opened) return opened.step
  if (error) return { status: 'error', error }
  const done = { closed: true, rootSource: source.id }
  if (rootZero) return { status: 'zero', ...done }
  return { ...(await correctCommission(db, opened.row, root, vatRate, false)), ...done }
}

async function processInvoiceOnce(db: Db, invoiceId: string, retry: boolean): Promise<Step> {
  const inv = (await must(
    db.from('sales_invoices').select(SOURCE_COLS).eq('id', invoiceId).maybeSingle(),
  )) as SourceInvoice | null
  if (!inv || !COMMISSION_KINDS.includes(inv.kind) || inv.status === 'draft' || inv.status === 'cancelled')
    return { status: 'not_applicable' }
  const existing = await commissionRow(db, { source: inv.id, reason: 'invoice' })
  if (existing && (await reconcileRow(db, existing)) !== 'error') return { status: 'exists' }
  if (existing && !retry) return { status: 'exists' }
  return isCorrectionKind(inv.kind)
    ? chargeCorrection(db, inv, existing?.id ?? null)
    : chargeInvoice(db, inv, existing?.id ?? null)
}

async function cancelInvoiceOnce(db: Db, invoiceId: string): Promise<Step> {
  const inv = await must(db.from('sales_invoices').select('id, status, number').eq('id', invoiceId).maybeSingle())
  if (!inv || inv.status !== 'cancelled') return { status: 'not_cancelled' }
  const orig = await commissionRow(db, { source: invoiceId, reason: 'invoice' })
  if (!orig || !counts(orig)) return { status: 'nothing' }
  // Nieudane cofnięcie ponawiamy (warunkowo – tylko jeden przebieg przejmie wiersz)
  const back = await commissionRow(db, { source: invoiceId, reason: 'cancel' })
  if (back && ((await reconcileRow(db, back)) !== 'error' || !(await dropFailedRow(db, back.id))))
    return { status: 'nothing' }
  const root = orig.corrects_commission_id ? await commissionRow(db, { id: orig.corrects_commission_id }) : orig
  if (!root) return { status: 'error', error: 'Nie znaleziono opłaty za fakturę pierwotną' }
  const vatRate = root.vat_rate || (await getOfficeCommissionSettings(db, true)).vatRate
  const opened = await openRow(db, {
    office_company_id: orig.office_company_id,
    client_company_id: orig.client_company_id,
    source_invoice_id: invoiceId,
    source_number: inv.number,
    source_currency: orig.source_currency,
    exchange_rate: orig.exchange_rate,
    base_net: -Number(orig.base_net),
    pct: Number(orig.pct),
    vat_rate: vatRate,
    amount: 0,
    corrects_commission_id: root.id,
    reason: 'cancel',
    status: 'pending',
  })
  if ('step' in opened) return opened.step
  const res = await correctCommission(db, opened.row, root, vatRate, root.id === orig.id)
  return { ...res, closed: true, rootSource: root.source_invoice_id }
}

/**
 * Prowizja od jednej faktury biura (po wystawieniu). Nowa faktura: nic nie robi, gdy program jest wyłączony, biuro nie
 * jest objęte prowizją, nabywca nie jest klientem biura w aplikacji albo prowizja już jest naliczona. Awaria odczytu
 * to wyjątek – zdarzenie zostanie ponowione.
 */
export async function processOfficeInvoice(invoiceId: string, opts: { retry?: boolean } = {}): Promise<Outcome> {
  const db = createServiceRoleClient()
  return finish(db, await processInvoiceOnce(db, invoiceId, !!opts.retry))
}

/** Anulowana faktura biura: prowizja wraca (anulowanie albo korekta faktury prowizyjnej), także po wyłączeniu biura. */
export async function processOfficeCancellation(invoiceId: string): Promise<Outcome> {
  const db = createServiceRoleClient()
  return finish(db, await cancelInvoiceOnce(db, invoiceId))
}

/** Po zamknięciu wiersza: korekty i anulowania, które czekały na tę fakturę pierwotną. Ich błąd nie zmienia wyniku. */
async function finish(db: Db, step: Step): Promise<Outcome> {
  if (step.closed && step.rootSource)
    await settleExisting(db, [step.rootSource], { retry: false }).catch(e =>
      console.error('[office-commission] czekające korekty:', (e as Error).message),
    )
  return step.error ? { status: step.status, error: step.error } : { status: step.status }
}

/**
 * Uzgodnienie już naliczonych opłat: korekty i anulowania faktur biura, których rejestr jeszcze nie uwzględnia.
 * Nie patrzy, czy opłata, biuro albo relacja z klientem są nadal włączone.
 */
async function settleExisting(
  db: Db,
  sources: string[],
  opts: { retry: boolean; deadline?: number },
): Promise<{ processed: number; cancelled: number; failed: number }> {
  type Inv = { id: string; status: string; issue_date: string | null }
  const found = new Map<string, Inv>()
  const add = async (col: 'id' | 'corrected_invoice_id', ids: string[]) => {
    const fresh: string[] = []
    for (const part of chunks(ids)) {
      const list = await fetchAll<Inv>((from, to) => {
        const q = db.from('sales_invoices').select('id, status, issue_date').in(col, part).neq('status', 'draft')
        return (col === 'id' ? q : q.in('kind', [...CORRECTION_KINDS])).order('id').range(from, to)
      })
      for (const i of list) {
        if (found.has(String(i.id))) continue
        found.set(String(i.id), i)
        fresh.push(String(i.id))
      }
    }
    return fresh
  }
  await add('id', sources)
  // Korekty, korekty korekt… (łańcuch po corrected_invoice_id)
  for (let next = sources; next.length;) next = await add('corrected_invoice_id', next)

  const rows: Pick<CommissionRow, 'source_invoice_id' | 'reason' | 'status' | 'zero_reason'>[] = []
  for (const part of chunks([...found.keys()]))
    rows.push(
      ...(((await must(
        db
          .from('office_commissions')
          .select('source_invoice_id, reason, status, zero_reason')
          .in('source_invoice_id', part),
      )) ?? []) as typeof rows),
    )
  const have = new Map(rows.map(r => [`${r.source_invoice_id}:${r.reason}`, r]))
  const open = (r: { status: string } | undefined) => !r || (opts.retry && r.status === 'error')
  const out = { processed: 0, cancelled: 0, failed: 0 }
  const isRoot = new Set(sources)
  const ordered = [...found.values()].sort(
    (a, b) => String(a.issue_date ?? '').localeCompare(String(b.issue_date ?? '')) || a.id.localeCompare(b.id),
  )
  for (const inv of ordered) {
    if (opts.deadline && Date.now() > opts.deadline) break
    const charge = have.get(`${inv.id}:invoice`)
    try {
      if (inv.status === 'cancelled') {
        if (!charge || !counts(charge) || !open(have.get(`${inv.id}:cancel`))) continue
        const r = await cancelInvoiceOnce(db, inv.id)
        if (r.closed) out.cancelled++
        if (r.error) out.failed++
      } else if (!isRoot.has(inv.id) && open(charge)) {
        const r = await processInvoiceOnce(db, inv.id, opts.retry)
        if (r.closed) out.processed++
        if (r.error) out.failed++
      }
    } catch (e) {
      out.failed++
      console.error(`[office-commission] uzgodnienie ${inv.id}:`, (e as Error).message)
    }
  }
  return out
}

/** Naliczenie trwa najwyżej kilkadziesiąt sekund; „pending” starsze niż tyle to przerwany przebieg. */
const PENDING_STALE_MS = 15 * 60_000

/**
 * Uzgadnia niezamknięty wiersz z fakturą MiSK o zapisanym w nim UUID i zwraca aktualny status wiersza. Numerów faktur
 * nie porównujemy (FV/1 pasowało do FV/10). Wiersz „w toku” młodszy niż PENDING_STALE_MS może tylko przejść na
 * „wystawiona” – resztę kończy przebieg, który go otworzył.
 */
async function reconcileRow(db: Db, row: CommissionRow, now = Date.now()): Promise<string> {
  if (!['pending', 'draft', 'error'].includes(row.status)) return row.status
  const set = async (status: string, patch: Record<string, unknown> = {}) => {
    const hit = await must(
      db
        .from('office_commissions')
        .update({ status, error: null, ...patch, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('status', row.status)
        .select('id'),
    )
    if (hit?.length) return status
    return (await commissionRow(db, { id: row.id }))?.status ?? 'error'
  }
  // Cofnięcie przez anulowanie faktury za opłatę (bez korekty): liczy się stan tamtej faktury
  if (row.reason === 'cancel' && row.corrects_commission_id && Number(row.amount) !== 0) {
    const root = await commissionRow(db, { id: row.corrects_commission_id })
    if (root?.commission_invoice_id && root.source_invoice_id === row.source_invoice_id) {
      const target = await commissionInvoice(db, root.commission_invoice_id)
      if (target?.status === 'cancelled') return set('issued', { commission_invoice_id: target.id })
    }
  }
  // Wiersz sprzed UUID (migracja 485) przerwany w trakcie: faktura mogła powstać, a nie ma po czym jej znaleźć.
  // Ponowienie mogłoby naliczyć opłatę drugi raz, więc tylko raport – zostaje „w toku” do ręcznego uzgodnienia.
  if (isLegacyUnmatched(row)) {
    if (row.error !== LEGACY_UNMATCHED) await updateRow(db, row.id, { error: LEGACY_UNMATCHED })
    return 'pending'
  }
  const own = row.planned_invoice_id ?? row.commission_invoice_id
  const inv = own ? await commissionInvoice(db, own) : null
  if (inv && inv.status !== 'draft' && inv.status !== 'cancelled') {
    const status = await set('issued', { commission_invoice_id: inv.id })
    if (row.corrects_commission_id) await releaseReferralCredit(db, row.corrects_commission_id)
    return status
  }
  if (row.status === 'pending' && Date.parse(String(row.created_at)) > now - PENDING_STALE_MS) return row.status
  if (!inv)
    return row.status === 'error'
      ? row.status
      : set('error', { error: 'Przerwane przed wystawieniem faktury – ponowienie automatyczne' })
  if (inv.status === 'cancelled')
    return set('skipped', { amount: 0, zero_reason: 'cancelled_by_misk', commission_invoice_id: inv.id })
  const items = await must(db.from('sales_invoice_items').select('id').eq('invoice_id', inv.id).limit(1))
  if (!items?.length) {
    // Pusty szkic z przerwanego przebiegu: usuwamy, ponowienie utworzy fakturę od nowa
    await must(db.from('sales_invoices').delete().eq('id', inv.id).eq('status', 'draft').select('id'))
    return row.status === 'error'
      ? row.status
      : set('error', { error: 'Przerwane w trakcie tworzenia faktury – ponowienie automatyczne' })
  }
  if (row.status === 'draft') return row.status
  return set('draft', {
    commission_invoice_id: inv.id,
    error: 'Przerwane po utworzeniu szkicu – wystaw szkic albo go usuń, a program naliczy opłatę od nowa',
  })
}

/** Wiersze przerwane w połowie i szkice (także wystawione potem ręcznie): dopasowanie do faktury po UUID. */
export async function recoverPendingCommissions(db: Db = createServiceRoleClient(), now = Date.now()): Promise<number> {
  const rows = await fetchAll<CommissionRow>((from, to) =>
    db
      .from('office_commissions')
      .select('*')
      .in('status', ['pending', 'draft'])
      .order('created_at')
      .order('id')
      .range(from, to),
  )
  let fixed = 0
  for (const row of rows) {
    try {
      if ((await reconcileRow(db, row, now)) !== row.status) fixed++
    } catch (e) {
      console.error(`[office-commission] uzgodnienie wiersza ${row.id}:`, (e as Error).message)
    }
  }
  return fixed
}

/**
 * Cron. Najpierw uzgodnienie już naliczonych opłat (przerwane przebiegi, korekty, anulowania) – zawsze, także przy
 * wyłączonej opłacie albo biurze. Potem, tylko gdy opłata jest włączona, faktury biur bez prowizji i ponowienia błędów.
 */
export async function syncOfficeCommissions(deadline = Date.now() + 20_000) {
  const db = createServiceRoleClient()
  const settings = await getOfficeCommissionSettings(db, true)
  const recovered = await recoverPendingCommissions(db)
  const charged = await fetchAll<{ source_invoice_id: string }>((from, to) =>
    db
      .from('office_commissions')
      .select('source_invoice_id')
      .eq('reason', 'invoice')
      .is('corrects_commission_id', null)
      .order('created_at')
      .order('id')
      .range(from, to),
  )
  const settled = await settleExisting(
    db,
    charged.map(r => String(r.source_invoice_id)),
    { retry: true, deadline },
  )
  let { processed, failed } = settled
  const { cancelled } = settled
  if (!settings.enabled) return { processed, cancelled, recovered, failed }

  await ensureOfficesListed(db).catch(() => 0)
  const offices = await fetchAll<{ company_id: string }>((from, to) =>
    db
      .from('office_commission_offices')
      .select('company_id')
      .eq('enabled', true)
      .eq('status', OFFICE_VERIFIED)
      .order('company_id')
      .range(from, to),
  )
  for (const o of offices) {
    if (Date.now() > deadline) break
    // Wszystkie faktury biura stronami: przy ponad 1000 nowe faktury nigdy nie dostałyby prowizji
    const invs = await fetchAll<{ id: string; status: string }>((from, to) =>
      db
        .from('sales_invoices')
        .select('id, status')
        .eq('company_id', o.company_id)
        .in('kind', COMMISSION_KINDS)
        .neq('status', 'draft')
        .gte('issue_date', settings.startDate)
        .order('issue_date', { ascending: true })
        .order('id')
        .range(from, to),
    )
    const have = new Map<string, string>()
    for (const part of chunks(invs.map(i => String(i.id)))) {
      const rows = await must(
        db
          .from('office_commissions')
          .select('source_invoice_id, status')
          .eq('reason', 'invoice')
          .in('source_invoice_id', part),
      )
      for (const r of rows ?? []) have.set(String(r.source_invoice_id), String(r.status))
    }
    for (const inv of invs) {
      if (Date.now() > deadline) break
      const st = have.get(String(inv.id))
      if (inv.status === 'cancelled' || (st && st !== 'error')) continue
      try {
        const r = await processOfficeInvoice(String(inv.id), { retry: true })
        if (r.status === 'issued') processed++
        if (r.error) failed++
      } catch (e) {
        failed++
        console.error(`[office-commission] faktura ${inv.id}:`, (e as Error).message)
      }
    }
  }
  return { processed, cancelled, recovered, failed }
}

/**
 * Wszystkie biura z programu trafiają na listę „Biura” same (z opłatą włączoną): firma, której Właściciel albo
 * Administrator prowadzi jako Księgowa inną firmę w MiSK. Wyłączenie opłaty albo zawieszenie zostaje zapisane
 * w wierszu biura, więc kolejne wywołanie go nie nadpisuje (tylko brakujące wiersze są dopisywane).
 */
export async function ensureOfficesListed(db: Db = createServiceRoleClient()): Promise<number> {
  const rows: { user_id: string; company_id: string; role: string }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('company_users')
      .select('user_id, company_id, role')
      .order('id')
      .range(from, from + 999)
    if (error) return 0
    rows.push(
      ...((data ?? []) as typeof rows).map(r => ({
        ...r,
        user_id: String(r.user_id),
        company_id: String(r.company_id),
      })),
    )
    if ((data ?? []).length < 1000) break
  }
  const officeIds = new Set<string>()
  for (const offices of officeLinks(rows).values()) for (const o of offices) officeIds.add(o)
  officeIds.delete(MISK_PLATFORM_COMPANY_ID)
  const seller = await billingCompany()
  if (seller) officeIds.delete(String(seller.id))
  if (!officeIds.size) return 0
  const [{ data: existing }, { data: comps }] = await Promise.all([
    allRows(db.from('office_commission_offices').select('company_id'), { key: 'company_id' }),
    rowsIn([...officeIds], part => db.from('companies').select('id, deleted_at, is_demo').in('id', part)),
  ])
  const have = new Set((existing ?? []).map(r => String(r.company_id)))
  await ensureOfficePromotions(db, [...new Set([...have, ...officeIds])], await getOfficeCommissionSettings(db)).catch(
    e => console.error('[office-commission] promocje biur:', (e as Error).message),
  )
  const add = (comps ?? [])
    .filter(c => !c.deleted_at && !c.is_demo && !have.has(String(c.id)))
    .map(c => ({
      company_id: String(c.id),
      enabled: true,
      status: 'pending',
      note: 'Dodane automatycznie (prowadzi jako Księgowa inną firmę w MiSK) – do weryfikacji',
    }))
  if (!add.length) return 0
  const { error } = await db
    .from('office_commission_offices')
    .upsert(add, { onConflict: 'company_id', ignoreDuplicates: true })
  return error ? 0 : add.length
}

/** Zawieszenie biura przez MiSK (np. brak opłaty): biuro widzi dane, ale nie może ich zmieniać. */
export async function adminSuspendOffice(input: {
  companyId: string
  suspend: boolean
  reason?: string | null
  userId: string
}): Promise<string | null> {
  const db = createServiceRoleClient()
  const { data: c } = await db.from('companies').select('id').eq('id', input.companyId).maybeSingle()
  if (!c) return 'Nie ma takiej firmy'
  const row = {
    company_id: input.companyId,
    suspended_at: input.suspend ? new Date().toISOString() : null,
    suspended_reason: input.suspend ? input.reason?.trim() || 'Brak opłaty za MiSK' : null,
    suspended_by: input.suspend ? input.userId : null,
    updated_at: new Date().toISOString(),
  }
  const { error } = await db.from('office_commission_offices').upsert(row, { onConflict: 'company_id' })
  return error ? safeErrorText(error.message) : null
}

/** Panel superadmina: biura (włączone i kandydaci), ostatnie prowizje. */
export async function officeCommissionOverview() {
  const db = createServiceRoleClient()
  await ensureOfficesListed(db).catch(() => 0)
  const [settings, { data: offRows }, { data: rows }, { data: officeUsers }, { data: promoRows }, issued] =
    await Promise.all([
      getOfficeCommissionSettings(db),
      db.from('office_commission_offices').select('*'),
      db.from('office_commissions').select('*').order('created_at', { ascending: false }).limit(300),
      db.from('users').select('id').eq('role', 'accountant_admin'),
      db.from('misk_office_promotions').select(PROMO_COLS),
      // Sumy biur z całego rejestru, nie z 300 ostatnich wierszy listy
      fetchAll<{ office_company_id: string; amount: number; created_at: string }>((from, to) =>
        db
          .from('office_commissions')
          .select('office_company_id, amount, created_at')
          .eq('status', 'issued')
          .order('created_at')
          .order('id')
          .range(from, to),
      ),
    ])
  const promoOf = new Map((promoRows ?? []).map(p => [String(p.company_id), p]))
  // Kandydaci: firmy, których Właścicielem jest konto biura (Administrator biura)
  const ownerIds = (officeUsers ?? []).map(u => String(u.id))
  const { data: ownedCu } = ownerIds.length
    ? await db.from('company_users').select('company_id').in('user_id', ownerIds).eq('role', 'company_owner')
    : { data: [] as { company_id: string }[] }
  const companyIds = new Set<string>([
    ...(offRows ?? []).map(r => String(r.company_id)),
    ...(ownedCu ?? []).map(r => String(r.company_id)),
  ])
  for (const r of rows ?? []) {
    companyIds.add(String(r.office_company_id))
    if (r.client_company_id) companyIds.add(String(r.client_company_id))
  }
  const invIds = (rows ?? []).map(r => r.commission_invoice_id).filter(Boolean) as string[]
  const [{ data: comps }, { data: invs }] = await Promise.all([
    companyIds.size
      ? db
          .from('companies')
          .select('id, name, nip, deleted_at, is_demo')
          .in('id', [...companyIds])
      : Promise.resolve({
          data: [] as {
            id: string
            name: string
            nip: string | null
            deleted_at: string | null
            is_demo: boolean | null
          }[],
        }),
    invIds.length
      ? rowsIn(invIds, part => db.from('sales_invoices').select('id, number, kind, status').in('id', part))
      : Promise.resolve({ data: [] as { id: string; number: string | null; kind: string; status: string }[] }),
  ])
  const comp = new Map((comps ?? []).map(c => [String(c.id), c]))
  const inv = new Map((invs ?? []).map(i => [String(i.id), i]))
  const offMap = new Map((offRows ?? []).map(r => [String(r.company_id), r]))
  const month = todayWarsaw().slice(0, 7)
  const totals = new Map<string, { month: number; total: number }>()
  for (const r of issued) {
    const t = totals.get(String(r.office_company_id)) ?? { month: 0, total: 0 }
    t.total += Number(r.amount)
    if (String(r.created_at).slice(0, 7) === month) t.month += Number(r.amount)
    totals.set(String(r.office_company_id), t)
  }
  const offices = await Promise.all(
    [...new Set([...offMap.keys(), ...(ownedCu ?? []).map(r => String(r.company_id))])]
      .filter(id => {
        const c = comp.get(id)
        return c && !c.deleted_at && !c.is_demo
      })
      .map(async id => {
        const c = comp.get(id)!
        const o = offMap.get(id)
        return {
          companyId: id,
          name: String(c.name ?? ''),
          nip: (c.nip as string | null) ?? null,
          enabled: o?.enabled === true,
          status: String(o?.status ?? 'pending') as OfficeStatus,
          verifiedAt: (o?.verified_at as string | null | undefined) ?? null,
          statusNote: (o?.status_note as string | null | undefined) ?? null,
          ...(await officeSignals(db, id)),
          suspendedAt: (o?.suspended_at as string | null | undefined) ?? null,
          suspendedReason: (o?.suspended_reason as string | null | undefined) ?? null,
          pct: o?.pct === null || o?.pct === undefined ? null : Number(o.pct),
          promo: promoOf.has(id)
            ? {
                pct: Number(promoOf.get(id)!.promo_pct),
                until: String(promoOf.get(id)!.promo_until).slice(0, 10),
                targetPct: Number(promoOf.get(id)!.target_pct),
                registeredAt: String(promoOf.get(id)!.registered_at),
              }
            : null,
          clients: (await officeClients(db, id)).size,
          month: round2(totals.get(id)?.month ?? 0),
          total: round2(totals.get(id)?.total ?? 0),
        }
      }),
  )
  return {
    settings,
    offices: offices.sort(
      (a, b) =>
        Number(b.status === 'pending') - Number(a.status === 'pending') ||
        Number(b.status === OFFICE_VERIFIED) - Number(a.status === OFFICE_VERIFIED) ||
        a.name.localeCompare(b.name),
    ),
    commissions: (rows ?? []).map(r => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      office: comp.get(String(r.office_company_id))?.name ?? '—',
      client: r.client_company_id ? (comp.get(String(r.client_company_id))?.name ?? '—') : null,
      sourceNumber: (r.source_number as string | null) ?? null,
      reason: String(r.reason),
      baseNet: Number(r.base_net),
      pct: Number(r.pct),
      amount: Number(r.amount),
      currency: String(r.currency),
      invoice: r.commission_invoice_id ? (inv.get(String(r.commission_invoice_id)) ?? null) : null,
      invoiceId: (r.commission_invoice_id as string | null) ?? null,
      status: String(r.status),
      zeroReason: (r.zero_reason as string | null) ?? null,
      error: (r.error as string | null) ?? null,
    })),
  }
}

/** Włączenie / wyłączenie biura i jego procent; biuro po id albo NIP-ie. */
export async function adminSetOffice(input: {
  companyId?: string
  nip?: string
  enabled?: boolean
  pct?: number | null
  note?: string | null
  status?: OfficeStatus
  statusNote?: string | null
  userId?: string
}) {
  const db = createServiceRoleClient()
  let companyId = input.companyId ?? null
  if (!companyId && input.nip) {
    const { data } = await db.from('companies').select('id, deleted_at, is_demo').eq('nip', cleanNipDigits(input.nip))
    companyId = (data ?? []).find(c => !c.deleted_at && !c.is_demo)?.id ?? null
    if (!companyId) return 'Nie znaleziono firmy o tym numerze'
  }
  if (!companyId) return 'Brak firmy'
  const seller = await billingCompany()
  if (seller && String(seller.id) === companyId) return 'Firma wystawiająca faktury MiSK nie może być biurem z prowizją'
  const row: Record<string, unknown> = { company_id: companyId, updated_at: new Date().toISOString() }
  if (input.enabled !== undefined) row.enabled = input.enabled
  if (input.pct !== undefined) row.pct = input.pct
  if (input.note !== undefined) row.note = input.note
  if (input.status !== undefined) {
    row.status = input.status
    row.verified_at = input.status === 'pending' ? null : new Date().toISOString()
    row.verified_by = input.status === 'pending' ? null : (input.userId ?? null)
    if (input.statusNote !== undefined) row.status_note = input.statusNote
  }
  const { error } = await db.from('office_commission_offices').upsert(row, { onConflict: 'company_id' })
  return error?.message ?? null
}

/**
 * Kontrola dla superadmina: klienci biur objętych prowizją, u których biuro w danym miesiącu pracowało
 * (dokumenty klienta w aplikacji), a nie wystawiło im faktury – bez faktury nie ma prowizji MiSK.
 * Za miesiąc M liczy się faktura biura wystawiona od 1. dnia M do końca M+1 (biura fakturują zwykle w kolejnym miesiącu).
 */
export async function officeClientsWithoutInvoice(month?: string) {
  const db = createServiceRoleClient()
  const now = todayWarsaw()
  const prev = addDaysIso(now.slice(0, 7) + '-01', -1).slice(0, 7)
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : prev
  const from = m + '-01'
  const monthStart = (d: string) => d.slice(0, 7) + '-01'
  const nextStart = monthStart(addDaysIso(from, 31))
  const to = addDaysIso(nextStart, -1)
  const windowEnd = addDaysIso(monthStart(addDaysIso(nextStart, 31)), -1)
  const { data: offices } = await db
    .from('office_commission_offices')
    .select('company_id')
    .eq('enabled', true)
    .eq('status', OFFICE_VERIFIED)
  const officeIds = (offices ?? []).map(o => String(o.company_id))
  const { data: names } = officeIds.length
    ? await db.from('companies').select('id, name').in('id', officeIds)
    : { data: [] as { id: string; name: string }[] }
  const officeName = new Map((names ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const rows: {
    officeId: string
    office: string
    clientId: string
    client: string
    nip: string
    documents: number
    lastInvoice: { number: string | null; date: string | null } | null
  }[] = []
  for (const officeId of officeIds) {
    const clients = await officeClients(db, officeId)
    if (!clients.size) continue
    const { data: invs } = await allRows(
      db
        .from('sales_invoices')
        .select('number, issue_date, buyer_nip, status, kind')
        .eq('company_id', officeId)
        .neq('status', 'draft')
        .neq('status', 'cancelled')
        .lte('issue_date', windowEnd)
        .order('issue_date', { ascending: false }),
    )
    const invoiced = new Set<string>()
    const last = new Map<string, { number: string | null; date: string | null }>()
    for (const i of invs ?? []) {
      if (!COMMISSION_KINDS.includes(String(i.kind).toUpperCase())) continue
      const nip = cleanNipDigits(i.buyer_nip)
      if (!nip) continue
      if (!last.has(nip))
        last.set(nip, { number: (i.number as string | null) ?? null, date: (i.issue_date as string | null) ?? null })
      if (i.issue_date && String(i.issue_date) >= from && !isCorrectionKind(String(i.kind).toUpperCase()))
        invoiced.add(nip)
    }
    const missing = [...clients.entries()].filter(([nip]) => !invoiced.has(nip))
    if (!missing.length) continue
    const { data: counters } = await db.rpc('office_document_counters', {
      company_ids: missing.map(([, c]) => c.id),
      d_from: from,
      d_to: to,
    })
    const docs = new Map<string, number>()
    for (const c of (counters ?? []) as { company_id: string; n: number }[]) {
      docs.set(String(c.company_id), (docs.get(String(c.company_id)) ?? 0) + Number(c.n ?? 0))
    }
    for (const [nip, c] of missing) {
      rows.push({
        officeId,
        office: officeName.get(officeId) ?? '—',
        clientId: c.id,
        client: c.name,
        nip,
        documents: docs.get(c.id) ?? 0,
        lastInvoice: last.get(nip) ?? null,
      })
    }
  }
  rows.sort((a, b) => b.documents - a.documents || a.office.localeCompare(b.office) || a.client.localeCompare(b.client))
  return { month: m, from, to, invoiceWindowEnd: windowEnd, rows }
}

/**
 * Które z firm to biura rachunkowe: nie płacą za pakiet, nie mają okresu próbnego ani rabatu, mają wszystko w cenie
 * opłaty 11%. Decyduje weryfikacja MiSK; bez niej – konto założone jako biuro (Właściciel z rolą accountant_admin).
 */
export async function officeCompanyIds(db: Db, companyIds: string[]): Promise<Set<string>> {
  const [listed, owners] = await Promise.all([
    rowsIn(
      companyIds,
      part => db.from('office_commission_offices').select('company_id, status').in('company_id', part),
      { key: 'company_id' },
    ),
    rowsIn(companyIds, part =>
      db
        .from('company_users')
        .select('company_id, user_id, role, users:user_id (role)')
        .in('company_id', part)
        .in('role', ['company_owner', 'accountant', 'accountant_admin']),
    ),
  ])
  const failed = listed.error ?? owners.error
  if (failed) throw new Error(failed.message)
  const status = new Map((listed.data ?? []).map(r => [String(r.company_id), String(r.status ?? 'pending')]))
  const out = new Set<string>()
  for (const [id, st] of status) if (st === 'verified' || st === 'pending') out.add(id)
  const rows = (owners.data ?? []) as unknown as {
    company_id: string
    user_id: string
    role: string
    users: { role: string | null } | null
  }[]
  // Właściciel, który jest w tej firmie także Księgową, prowadzi ją jako klienta (albo własną firmę) – to nie biuro
  const asClient = new Set(rows.filter(r => r.role !== 'company_owner').map(r => `${r.company_id}\n${r.user_id}`))
  for (const o of rows)
    if (
      o.role === 'company_owner' &&
      !status.has(String(o.company_id)) &&
      o.users?.role === 'accountant_admin' &&
      !asClient.has(`${o.company_id}\n${o.user_id}`)
    )
      out.add(String(o.company_id))
  return out
}

/**
 * Które z firm płacą za pakiet o 129 zł mniej (cennik: „Z biurem rachunkowym”): firmę prowadzi w MiSK biuro rachunkowe
 * (osoba z biura ma w niej rolę księgowej) albo firma przyszła z polecenia biura. Samo biuro nie jest klientem biura.
 */
export async function officeClientIds(db: Db, companyIds: string[]): Promise<Set<string>> {
  const [accountants, referrals] = await Promise.all([
    rowsIn(companyIds, part =>
      db
        .from('company_users')
        .select('company_id, user_id')
        .in('company_id', part)
        .in('role', ['accountant', 'accountant_admin']),
    ),
    rowsIn(companyIds, part =>
      db
        .from('referrals')
        .select('referred_company_id, referrer_user_id')
        .in('referred_company_id', part)
        .eq('status', 'active')
        .not('referrer_user_id', 'is', null),
    ),
  ])
  const failed = accountants.error ?? referrals.error
  if (failed) throw new Error(failed.message)
  const pairs = [
    ...(accountants.data ?? []).map(r => ({ company: String(r.company_id), user: String(r.user_id) })),
    ...(referrals.data ?? []).map(r => ({ company: String(r.referred_company_id), user: String(r.referrer_user_id) })),
  ]
  if (!pairs.length) return new Set()
  const staff = await rowsIn(
    pairs.map(p => p.user),
    part =>
      db
        .from('company_users')
        .select('company_id, user_id')
        .in('user_id', part)
        .in('role', ['company_owner', 'company_admin']),
  )
  if (staff.error) throw new Error(staff.error.message)
  const officesOf = new Map<string, string[]>()
  for (const s of staff.data ?? [])
    officesOf.set(String(s.user_id), [...(officesOf.get(String(s.user_id)) ?? []), String(s.company_id)])
  const offices = await officeCompanyIds(db, [...new Set([...companyIds, ...[...officesOf.values()].flat()])])
  return new Set(
    pairs
      .filter(
        p => !offices.has(p.company) && (officesOf.get(p.user) ?? []).some(o => o !== p.company && offices.has(o)),
      )
      .map(p => p.company),
  )
}

/** Zweryfikowane biura (płacą prowizję) – dla fakturowania pakietów i listy klientów w „Administrator MiSK”. */
export async function verifiedOfficeIds(db: Db = createServiceRoleClient()): Promise<Map<string, OfficeStatus>> {
  const { data } = await db.from('office_commission_offices').select('company_id, status')
  return new Map((data ?? []).map(r => [String(r.company_id), String(r.status ?? 'pending') as OfficeStatus]))
}
