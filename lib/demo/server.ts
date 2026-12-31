import { APP_TIME_ZONE } from '@/lib/country'
import crypto from 'crypto'
import { ibanCheckDigits, nipCheckDigit } from '@/lib/country/pl/identifiers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { calcInvoice } from '@/lib/invoicing/calc'
import { DEMO_DATA, type DemoDataset, type DemoLine } from './data'
import {
  DEMO_INFO,
  DEMO_TTL_DAYS,
  OFFICE_CLIENTS,
  PRODUCTION_MODULES,
  isDemoCompanyKind,
  type DemoCompanyKind,
} from './kinds'
import { categoriesForIndustry, industryForPkd } from '@/lib/invoicing/industry-categories'
import { DEMO_LOGOS } from './logos'
import { removeDemoAccountant } from './accountant-view'
import { prepareCashReport, type CashRate } from '@/lib/cash-register/core'
import { fakeUaIban, randomEdrpou, randomRnokpp, uaDemoObligations, uaPayroll, uaTranslit } from '@/lib/country/ua/demo'
import { DEMO_PHOTO_PREFIX } from '@/lib/vehicle-history/core'
import { wzKey } from '@/lib/purchases/wz-core'
import { DEFAULT_LEVELS, levelFor, poNet } from '@/lib/produkcja/core'
import { round2 } from '@/lib/utils'
import { taxDueDate } from '@/lib/tax/due-dates'

/**
 * Tworzenie, reset i usuwanie firm demo. Każda osoba dostaje własną kopię firmy demo,
 * więc nie widzi zmian innych osób. Reset = usunięcie firmy (kaskadowo z danymi) i utworzenie od nowa pod tym samym id.
 */

type Supa = ReturnType<typeof createServiceRoleClient>

const uuid = () => crypto.randomUUID()

/** Data w Polsce przesunięta o n dni wstecz (YYYY-MM-DD). */
function day(daysAgo: number, base = new Date()): string {
  const d = new Date(base.getTime() - daysAgo * 86400000)
  return d.toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
}
const addDays = (iso: string, n: number) =>
  new Date(new Date(iso + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10)

/** Losowy fikcyjny NIP z prefiksem 000 (taki urząd skarbowy nie istnieje). */
function randomFakeNip(): string {
  for (;;) {
    const body = '000' + String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    const sum = nipCheckDigit(body)
    if (sum < 10) return body + String(sum)
  }
}

/** Fikcyjny numer rachunku (NRB) z poprawną sumą kontrolną i nieistniejącym numerem banku 0000 0000. */
function fakeAccount(): string {
  const bban =
    '00000000' + String(crypto.randomInt(0, 1e8)).padStart(8, '0') + String(crypto.randomInt(0, 1e8)).padStart(8, '0')
  return ibanCheckDigits('PL', bban) + bban
}

function vatOf(net: number, rate: string): number {
  const r = Number(rate)
  return Number.isFinite(r) ? round2((net * r) / 100) : 0
}

function lineTotals(lines: DemoLine[]) {
  const c = calcInvoice(
    lines.map(l => ({ quantity: l.qty, unit_price: l.price, vat_rate: l.vat })),
    'net',
  )
  return {
    items: lines.map((l, i) => ({
      ...l,
      rate: l.vat,
      net: c.items[i].net,
      vatAmount: c.items[i].vat,
      gross: c.items[i].gross,
    })),
    net: c.net_total,
    vat: c.vat_total,
    gross: c.gross_total,
    breakdown: c.breakdown,
  }
}

export async function insert(supabase: Supa, table: string, rows: Record<string, unknown> | Record<string, unknown>[]) {
  const list = Array.isArray(rows) ? rows : [rows]
  if (!list.length) return
  const { error } = await supabase.from(table).insert(list)
  if (error) throw new Error(`[demo] ${table}: ${error.message}`)
}

/** Tabele z company_id bez klucza obcego do companies (nie znikają kaskadowo). */
const LOOSE_TABLES = [
  // komplety opon przed klientami przechowalni (klucz obcy RESTRICT zatrzymałby kasowanie firmy)
  'tire_sets',
  'marketplace_orders',
  'marketplace_sellers',
  'invoice_line_allocations',
  'invoice_contractors',
  'client_notifications',
  'tax_obligation_payments',
  'tax_obligations',
  'notification_history',
  'conversations',
  'ai_interactions',
  'ai_suggestions',
  'ai_token_usage',
  'company_phones',
  'whatsapp_messages',
  'archived_invoices',
  'integration_requests',
]

/** Usuwa firmę demo ze wszystkimi danymi. Odmawia dla firmy, która nie jest demo. */
export async function purgeDemoCompany(companyId: string): Promise<void> {
  const supabase = createServiceRoleClient()
  const { data: c } = await supabase.from('companies').select('id, is_demo').eq('id', companyId).maybeSingle()
  if (!c) return
  if ((c as { is_demo?: boolean }).is_demo !== true) throw new Error('To nie jest firma demo')
  for (const t of LOOSE_TABLES) {
    await supabase
      .from(t)
      .delete()
      .eq('company_id', companyId)
      .then(
        () => undefined,
        () => undefined,
      )
  }
  const { error } = await supabase.from('companies').delete().eq('id', companyId).eq('is_demo', true)
  if (error) throw new Error(error.message)
}

type DemoRole = 'company_owner' | 'accountant'
type TaxOverride = (typeof OFFICE_CLIENTS)[number]['override']

/**
 * Tworzy firmę demo danego rodzaju z danymi i przypisuje użytkownika: jako właściciela
 * albo (demo biura rachunkowego) jako księgową tej firmy.
 */
export async function createDemoCompany(
  userId: string,
  kind: DemoCompanyKind,
  companyId = `demo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
  opts: { role?: DemoRole; override?: TaxOverride } = {},
) {
  const supabase = createServiceRoleClient()
  const ds = DEMO_DATA[kind]
  const info = DEMO_INFO[kind]
  const now = new Date().toISOString()
  const role: DemoRole = opts.role ?? 'company_owner'

  // Firma (NIP losowy fikcyjny: w bazie NIP aktywnej firmy musi być unikalny).
  // MiSK Україна: ФОП – РНОКПП (10 cyfr), ТОВ – ЄДРПОУ (8 cyfr)
  const newTaxId = () =>
    ds.ua ? (ds.ua.kind === 'tov' ? randomEdrpou() : randomRnokpp(!!ds.company.ownerFemale)) : randomFakeNip()
  let nip = newTaxId()
  for (let i = 0; i < 6; i++) {
    const { error } = await supabase.from('companies').insert({
      id: companyId,
      name: ds.company.name,
      nip,
      regon: ds.company.regon,
      address: ds.company.street,
      street: ds.company.street,
      city: ds.company.city,
      postal_code: ds.company.postal,
      voivodeship: ds.company.voivodeship,
      legal_form: ds.company.legal_form,
      tax_form: opts.override?.tax_form ?? ds.company.tax_form,
      accounting_records: opts.override?.accounting_records ?? ds.company.accounting_records,
      ryczalt_rate: opts.override?.ryczalt_rate ?? ds.company.ryczalt_rate ?? null,
      pkd_main: ds.company.pkd_main,
      vat_payer: ds.ua ? ds.ua.vatPayer : true,
      status: 'active',
      invoice_categories_seeded: true,
      // Kasa fiskalna tylko w rodzajach demo, które mają raporty z kasy
      // Moduły produkcyjne (karty produktów, zamówienia zakupu, niezgodności) tylko w demo firmy produkcyjnej
      disabled_modules: [
        ...info.disabledModules,
        ...(ds.cashReports?.length ? [] : ['cash_register']),
        ...PRODUCTION_MODULES,
        // Historia pojazdów tylko tam, gdzie demo ma auta klientów (myjnia i oklejanie)
        ...(ds.vehicleHistory?.length ? [] : ['vehicle_history']),
        'service_orders',
        'passes',
        'work_agency',
        'recipes',
        'rentals',
        'equipment_rental',
        'fuel_cards',
        'job_time',
        'complaints',
      ],
      is_demo: true,
      demo_kind: kind,
      demo_last_used_at: now,
      created_at: now,
      updated_at: now,
    })
    if (!error) break
    if (!/nip|duplicate|unique/i.test(error.message) || i === 5) throw new Error(`[demo] companies: ${error.message}`)
    nip = randomFakeNip()
  }

  try {
    await seedCompany(supabase, companyId, userId, ds, nip, DEMO_LOGOS[kind] ?? null, role)
  } catch (e) {
    // Niepełna firma demo nie zostaje
    await purgeDemoCompany(companyId).catch(() => undefined)
    throw e
  }
  return { companyId, name: ds.company.name }
}

/**
 * Demo biura rachunkowego: kilka firm-klientów (OFFICE_CLIENTS), w każdej użytkownik jest księgową.
 * Zwraca pierwszą firmę. Gdy coś się nie uda, usuwa już utworzone firmy.
 */
export async function createDemoOffice(userId: string): Promise<{ companyId: string; companyIds: string[] }> {
  const ids: string[] = []
  try {
    for (const c of OFFICE_CLIENTS) {
      const r = await createDemoCompany(userId, c.kind, undefined, { role: 'accountant', override: c.override })
      ids.push(r.companyId)
    }
  } catch (e) {
    for (const id of ids) await purgeDemoCompany(id).catch(() => undefined)
    throw e
  }
  return { companyId: ids[0], companyIds: ids }
}

/** Czy użytkownik ma już demo biura rachunkowego (jest księgową w firmie demo). */
export async function demoOfficeCompanyId(userId: string): Promise<string | null> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, companies!inner(is_demo)')
    .eq('user_id', userId)
    .eq('role', 'accountant')
    .eq('companies.is_demo', true)
    .limit(1)
  return (data?.[0] as { company_id?: string } | undefined)?.company_id ?? null
}

async function seedCompany(
  supabase: Supa,
  companyId: string,
  userId: string,
  ds: DemoDataset,
  nip: string,
  logo: string | null,
  role: DemoRole,
) {
  const base = new Date()
  const today = day(0, base)
  const co = ds.company
  // MiSK Україна: waluta, kraj i teksty dokumentów
  const ua = !!ds.ua
  const currency = ua ? 'UAH' : 'PLN'
  const country = ua ? 'UA' : 'PL'

  await insert(supabase, 'company_users', {
    id: `cu-demo-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    company_id: companyId,
    user_id: userId,
    role,
    is_primary_contact: role === 'company_owner',
  })

  await insert(supabase, 'invoice_settings', {
    company_id: companyId,
    number_pattern: '{NR}/{MM}/{RRRR}',
    number_reset: 'monthly',
    default_payment_days: 14,
    default_payment_method: 'transfer',
    default_place_of_issue: co.city,
    default_calc_from: 'net',
    seller_email: co.email,
    seller_phone: co.phone,
    seller_country: country,
    reminders_enabled: false,
    email_copy_to_self: false,
    // Fikcyjne logo: widoczne na fakturach, ofertach i protokołach demo
    logo_data: logo,
  })

  const accountId = uuid()
  const accountNumber = ua ? fakeUaIban() : fakeAccount()
  await insert(supabase, 'company_bank_accounts', {
    id: accountId,
    company_id: companyId,
    name: ua ? 'Поточний рахунок' : 'Rachunek firmowy',
    account_number: accountNumber,
    bank_name: co.bank,
    currency,
    is_default: true,
    kind: 'main',
    source: 'manual',
    status: 'active',
  })

  // Kategorie kosztów i zakresy. Przy categoriesFromPkd: zestaw branżowy dobrany z kodu PKD (jak w nowej prawdziwej firmie).
  const catIds = new Map<string, string>()
  const categories: { name: string; color?: string }[] = ds.categoriesFromPkd
    ? categoriesForIndustry(industryForPkd(co.pkd_main))
    : ds.categories.map(name => ({ name }))
  await insert(
    supabase,
    'invoice_categories',
    categories.map((c, i) => {
      const id = uuid()
      catIds.set(c.name, id)
      return {
        id,
        company_id: companyId,
        name: c.name,
        ...(c.color ? { color: c.color } : {}),
        sort_order: ds.categoriesFromPkd ? (i + 1) * 10 : i,
      }
    }),
  )
  if (ds.scopes?.length) {
    await insert(
      supabase,
      'invoice_scopes',
      ds.scopes.map((name, i) => ({ id: uuid(), company_id: companyId, name, sort_order: i })),
    )
  }

  // Projekty
  const projectIds = ds.projects.map(() => uuid())
  await insert(
    supabase,
    'projects',
    ds.projects.map((p, i) => ({
      id: projectIds[i],
      company_id: companyId,
      name: p.name,
      buyer_name: p.buyer.name,
      buyer_nip: p.buyer.nip ?? null,
      contract_number: p.contract,
      start_date: day(p.startDaysAgo, base),
      end_date: day(-p.endInDays, base),
      retention_percent: p.retention,
      reminder_years: 3,
      reminder_months: 0,
      retention_due_date: addDays(day(-p.endInDays, base), 365 * 3),
      status: p.status,
      created_by: userId,
    })),
  )

  // Kontrahenci (nabywcy z NIP-em)
  const buyers = new Map<string, (typeof ds.sales)[number]['buyer']>()
  for (const s of [...ds.sales.map(s => s.buyer), ...ds.offers.map(o => o.buyer), ...ds.projects.map(p => p.buyer)]) {
    if (s?.nip && !buyers.has(s.nip)) buyers.set(s.nip, s)
  }
  await insert(
    supabase,
    'invoice_contractors',
    [...buyers.values()].map(b => ({
      id: uuid(),
      company_id: companyId,
      name: b!.name,
      nip: b!.nip,
      address: b!.street ?? null,
      postal_code: b!.postal ?? null,
      city: b!.city ?? null,
      country,
      email: b!.email ?? null,
      phone: b!.phone ?? null,
      source: 'manual',
    })),
  )

  // Cennik usług i produktów
  await insert(
    supabase,
    'invoice_products',
    ds.products.map(p => ({
      id: uuid(),
      company_id: companyId,
      name: p.name,
      kind: p.kind,
      unit: p.unit,
      net_price: p.price,
      vat_rate: p.vat,
      currency,
      active: true,
      category: p.category,
      description: p.description ?? null,
    })),
  )

  const seller = {
    name: co.name,
    nip,
    address: co.street,
    postal_code: co.postal,
    city: co.city,
    country,
    email: co.email,
    phone: co.phone,
    regon: co.regon,
    krs: null,
    bdo: null,
  }

  // Wyciąg bankowy (jeden import na całe demo)
  const importId = uuid()
  const txRows: Record<string, unknown>[] = []
  const salePayments: Record<string, unknown>[] = []
  const purchasePayments: Record<string, unknown>[] = []
  const addTx = (
    date: string,
    amount: number,
    name: string,
    title: string,
    matched: boolean,
    matchedAmount?: number,
  ) => {
    const id = uuid()
    txRows.push({
      id,
      company_id: companyId,
      import_id: importId,
      bank_account_id: accountId,
      booking_date: date,
      amount,
      currency,
      counterparty_name: name,
      title,
      dedupe_key: `demo-${id}`,
      status: matched ? 'matched' : 'new',
      matched_amount: matched ? Math.abs(matchedAmount ?? amount) : 0,
    })
    return id
  }

  // Faktury sprzedaży
  const counters = new Map<string, number>()
  const invoiceRows: Record<string, unknown>[] = []
  const itemRows: Record<string, unknown>[] = []
  let recurringTemplate: { id: string; buyerEmail: string | null; name: string } | null = null
  const sorted = [...ds.sales].sort((a, b) => b.daysAgo - a.daysAgo)
  for (const s of sorted) {
    const id = uuid()
    const issue = day(s.daysAgo, base)
    const period = issue.slice(0, 7)
    const t = lineTotals(s.lines)
    let number: string | null = null
    let seq: number | null = null
    if (!s.draft) {
      seq = (counters.get(period) ?? 0) + 1
      counters.set(period, seq)
      number = `${seq}/${issue.slice(5, 7)}/${issue.slice(0, 4)}`
    }
    const method = s.method ?? 'transfer'
    const due = addDays(issue, s.dueDays ?? (method === 'transfer' ? 14 : 0))
    const paidAmount = s.paid === 'paid' ? t.gross : s.paid === 'partial' ? round2(t.gross * 0.5) : 0
    const paidAt = s.paid === 'unpaid' ? null : addDays(issue, Math.min(s.dueDays ?? 10, Math.max(s.daysAgo - 1, 0)))
    invoiceRows.push({
      id,
      company_id: companyId,
      kind: 'VAT',
      status: s.draft ? 'draft' : 'issued',
      number,
      number_seq: seq,
      number_period: s.draft ? null : period,
      number_series: 'VAT',
      issue_date: issue,
      sale_date: issue,
      place_of_issue: co.city,
      due_date: due,
      payment_method: method,
      payment_status: s.paid === 'paid' ? 'paid' : s.paid === 'partial' ? 'partial' : 'unpaid',
      paid_amount: paidAmount,
      paid_at: s.paid === 'paid' ? paidAt : null,
      bank_account_id: accountId,
      bank_account: accountNumber,
      currency,
      calc_from: 'net',
      seller,
      buyer_id_type: s.buyer?.nip ? 'NIP' : 'NONE',
      buyer_nip: s.buyer?.nip ?? null,
      buyer_name: s.buyer?.name ?? s.buyerPerson ?? (ua ? 'Роздрібний покупець' : 'Klient detaliczny'),
      buyer_address: s.buyer?.street ?? null,
      buyer_postal_code: s.buyer?.postal ?? null,
      buyer_city: s.buyer?.city ?? null,
      buyer_country: country,
      buyer_email: s.buyer?.email ?? null,
      net_total: t.net,
      vat_total: t.vat,
      gross_total: t.gross,
      vat_total_pln: t.vat,
      vat_breakdown: t.breakdown,
      split_payment: false,
      reverse_charge: false,
      cash_method: false,
      // MiSK Україна: bez KSeF (податкові накладні w ЄРПН to osobny etap)
      ksef_status: s.draft || ua ? 'not_sent' : 'accepted',
      ksef_number:
        s.draft || ua ? null : `DEMO-${issue.replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      ksef_accepted_at: s.draft || ua ? null : `${issue}T10:00:00Z`,
      project_id: s.project !== undefined ? projectIds[s.project] : null,
      reminders_disabled: true,
      created_by: userId,
      issued_by: s.draft ? null : userId,
      created_via: 'demo',
      created_at: `${issue}T09:00:00Z`,
    })
    t.items.forEach((it, i) =>
      itemRows.push({
        id: uuid(),
        invoice_id: id,
        position: i + 1,
        is_before: false,
        name: it.name,
        unit: it.unit,
        quantity: it.qty,
        unit_price: it.price,
        discount_pct: 0,
        vat_rate: it.rate,
        net: it.net,
        vat: it.vatAmount,
        gross: it.gross,
      }),
    )
    if (paidAmount > 0 && paidAt) {
      const txId =
        method === 'transfer'
          ? addTx(
              paidAt,
              paidAmount,
              s.buyer?.name ?? s.buyerPerson ?? (ua ? 'Надходження' : 'Wpłata'),
              ua ? `Оплата згідно з рахунком № ${number}` : `Zapłata za fakturę ${number}`,
              true,
              paidAmount,
            )
          : null
      salePayments.push({
        id: uuid(),
        company_id: companyId,
        invoice_id: id,
        amount: paidAmount,
        payment_date: paidAt,
        method,
        kind: 'payment',
        source: txId ? 'bank_file' : 'manual',
        bank_transaction_id: txId,
        created_by: userId,
      })
    }
    if (s.recurringTemplate)
      recurringTemplate = {
        id,
        buyerEmail: s.buyer?.email ?? null,
        name: ua ? `Абонемент – ${s.buyer?.name ?? 'клієнт'}` : `Abonament – ${s.buyer?.name ?? 'klient'}`,
      }
  }
  // Pozycji wystawionej faktury nie da się dopisać (strażnik z migracji 372) – jak w aplikacji:
  // najpierw szkic z pozycjami, potem wystawienie.
  const issuedIds = invoiceRows.filter(r => r.status === 'issued').map(r => r.id as string)
  await insert(
    supabase,
    'sales_invoices',
    invoiceRows.map(r => ({ ...r, status: 'draft' })),
  )
  await insert(supabase, 'sales_invoice_items', itemRows)
  if (issuedIds.length) {
    const { error } = await supabase.from('sales_invoices').update({ status: 'issued' }).in('id', issuedIds)
    if (error) throw new Error(`[demo] sales_invoices (wystawienie): ${error.message}`)
  }
  await insert(
    supabase,
    'invoice_counters',
    [...counters.entries()].map(([period, last]) => ({
      company_id: companyId,
      series: 'VAT',
      period,
      last_number: last,
    })),
  ).catch(e => console.error((e as Error).message))

  if (recurringTemplate) {
    const next = addDays(today, 30 - (Number(today.slice(8, 10)) % 30))
    await insert(supabase, 'recurring_invoices', {
      id: uuid(),
      company_id: companyId,
      template_invoice_id: recurringTemplate.id,
      name: recurringTemplate.name,
      frequency: 'monthly',
      interval_count: 1,
      next_run: next,
      anchor_day: 1,
      generated_count: 2,
      sale_date_mode: 'issue',
      payment_days: 14,
      auto_issue: true,
      auto_ksef: false,
      auto_email: true,
      active: true,
      buyer_email: recurringTemplate.buyerEmail,
      created_by: userId,
    }).catch(e => console.error((e as Error).message))
  }

  // Faktury zakupu (jak pobrane z KSeF)
  const purchaseRows: Record<string, unknown>[] = []
  ds.purchases.forEach((p, i) => {
    const id = uuid()
    const issue = day(p.daysAgo, base)
    const vat = vatOf(p.net, p.vat)
    const gross = round2(p.net + vat)
    const due = addDays(issue, p.dueDays ?? 14)
    const paidAt = p.paid ? addDays(issue, Math.min(7, Math.max(p.daysAgo - 1, 0))) : null
    const docNumber = ua
      ? `РН-${String(100 + i).padStart(4, '0')}/${issue.slice(5, 7)}`
      : `FV ${100 + i}/${issue.slice(5, 7)}/${issue.slice(0, 4)}`
    purchaseRows.push({
      id,
      company_id: companyId,
      ksef_number: `DEMO-Z-${issue.replace(/-/g, '')}-${String(i + 1).padStart(3, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      invoice_number: `FV ${100 + i}/${issue.slice(5, 7)}/${issue.slice(0, 4)}`,
      issue_date: issue,
      invoicing_date: `${issue}T08:00:00Z`,
      acquisition_date: `${issue}T08:00:00Z`,
      seller_nip: p.seller.nip ?? null,
      seller_name: p.seller.name,
      buyer_identifier_type: 'Nip',
      buyer_identifier_value: nip,
      buyer_nip: nip,
      buyer_name: co.name,
      net_amount: p.net,
      vat_amount: vat,
      gross_amount: gross,
      currency,
      invoicing_mode: 'Online',
      invoice_type: 'Vat',
      form_code: 'FA',
      subject_type: 'Subject2',
      status: 'imported',
      review_status: p.review ?? 'accepted',
      payment_status: p.paid ? 'paid' : 'unpaid',
      paid_amount: p.paid ? gross : 0,
      paid_at: paidAt,
      // Jak w prawdziwej firmie: do zatwierdzenia = niezaksięgowana, zatwierdzona = koszt z datą księgowania
      // (bez daty faktura nie wchodzi do rejestru VAT ani do JPK)
      booking_type: p.review === 'new' ? 'none' : 'cost',
      booking_date: p.review === 'new' ? null : issue,
      notes: p.title,
      source: 'manual',
      category_id: catIds.get(p.category) ?? null,
      project_id: p.project !== undefined ? projectIds[p.project] : null,
      due_date: due,
      imported_at: `${issue}T08:00:00Z`,
    })
    if (p.paid && paidAt) {
      const txId = addTx(
        paidAt,
        -gross,
        p.seller.name,
        ua ? `Оплата за ${docNumber}, ${p.title}` : `Zapłata za ${docNumber}`,
        true,
        gross,
      )
      purchasePayments.push({
        id: uuid(),
        company_id: companyId,
        ksef_invoice_id: id,
        bank_transaction_id: txId,
        amount: gross,
        payment_date: paidAt,
        source: 'bank_file',
        created_by: userId,
      })
    }
  })
  await insert(supabase, 'ksef_imported_invoices', purchaseRows)

  for (const e of ds.bankExtras) addTx(day(e.daysAgo, base), e.amount, e.name, e.title, false)

  const dates = txRows.map(t => t.booking_date as string).sort()
  await insert(supabase, 'bank_imports', {
    id: importId,
    company_id: companyId,
    bank_account_id: accountId,
    file_name: ua ? 'vypyska-demo.mt940' : 'wyciag-demo.mt940',
    format: 'mt940',
    date_from: dates[0] ?? today,
    date_to: dates[dates.length - 1] ?? today,
    total_count: txRows.length,
    new_count: txRows.length,
    matched_count: txRows.filter(t => t.status === 'matched').length,
    created_by: userId,
    account_number: accountNumber,
  })
  await insert(supabase, 'bank_transactions', txRows)
  await insert(supabase, 'sales_invoice_payments', salePayments)
  await insert(supabase, 'purchase_invoice_payments', purchasePayments)

  // Oferty (numer OF/n/rok)
  const offerIds: string[] = []
  const offersSorted = ds.offers.map((o, i) => ({ o, i })).sort((a, b) => b.o.daysAgo - a.o.daysAgo)
  const offerSeq = new Map<number, number>()
  const offerRows: Record<string, unknown>[] = []
  for (const { o, i } of offersSorted) {
    const id = uuid()
    offerIds[i] = id
    const issue = day(o.daysAgo, base)
    const year = Number(issue.slice(0, 4))
    const seq = (offerSeq.get(year) ?? 0) + 1
    offerSeq.set(year, seq)
    const t = lineTotals(o.lines)
    offerRows.push({
      id,
      company_id: companyId,
      number: `OF/${seq}/${year}`,
      number_seq: seq,
      number_year: year,
      title: o.title,
      status: o.status,
      issue_date: issue,
      valid_until: addDays(issue, 30),
      buyer_name: o.buyer.name,
      buyer_nip: o.buyer.nip ?? null,
      buyer_address: o.buyer.street ?? null,
      buyer_postal_code: o.buyer.postal ?? null,
      buyer_city: o.buyer.city ?? null,
      buyer_email: o.buyer.email ?? null,
      buyer_phone: o.buyer.phone ?? null,
      project_id: o.project !== undefined ? projectIds[o.project] : null,
      currency,
      items: o.lines.map(l => ({
        product_id: null,
        name: l.name,
        description: null,
        unit: l.unit,
        quantity: String(l.qty),
        unit_price: String(l.price),
        discount_pct: '0',
        vat_rate: l.vat,
      })),
      net_total: t.net,
      vat_total: t.vat,
      gross_total: t.gross,
      notes: o.notes ?? null,
      vehicle: o.vehicle ?? null,
      created_by: userId,
      created_at: `${issue}T09:00:00Z`,
    })
  }
  await insert(supabase, 'sales_offers', offerRows)

  // Protokoły odbioru auta
  const protoSeq = new Map<number, number>()
  const protocolRows = [...ds.protocols]
    .sort((a, b) => b.daysAgo - a.daysAgo)
    .map(p => {
      const o = ds.offers[p.offerIndex]
      const d = day(p.daysAgo, base)
      const year = Number(d.slice(0, 4))
      const seq = (protoSeq.get(year) ?? 0) + 1
      protoSeq.set(year, seq)
      return {
        id: uuid(),
        company_id: companyId,
        offer_id: offerIds[p.offerIndex],
        number: `PO/${seq}/${year}`,
        number_seq: seq,
        number_year: year,
        status: p.status,
        work_date: d,
        buyer_name: o.buyer.name,
        buyer_phone: o.buyer.phone ?? null,
        buyer_email: o.buyer.email ?? null,
        vehicle: o.vehicle ?? null,
        works: p.works,
        photos: p.photos,
        notes: p.notes,
        handed_over_to: p.handedOverTo,
        created_by: userId,
      }
    })
  await insert(supabase, 'work_protocols', protocolRows)

  // Pracownicy: umowy o pracę (Kadry) i zlecenia (listy obecności)
  const employees = ds.workers.filter(w => w.kind === 'employment_contract')
  const employeeIds = employees.map(() => uuid())
  await insert(
    supabase,
    'employees',
    employees.map((w, i) => ({
      id: employeeIds[i],
      company_id: companyId,
      first_name: w.first,
      last_name: w.last,
      email: ua
        ? `${uaTranslit(w.first)}.${uaTranslit(w.last)}@example.com`
        : `${w.first}.${w.last}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l') + '@example.com',
      position: w.position,
      hire_date: day(w.startDaysAgo, base),
      city: co.city,
      status: 'active',
      contract_type: 'employment_contract',
      created_by: userId,
    })),
  )
  await insert(
    supabase,
    'attendance_workers',
    ds.workers
      .filter(w => w.kind === 'civil_law')
      .map((w, i) => ({
        id: uuid(),
        company_id: companyId,
        first_name: w.first,
        last_name: w.last,
        position: w.position,
        address: `${co.street}, ${co.postal} ${co.city}`,
        contract_number: ua ? `ЦПД/${i + 1}/${today.slice(0, 4)}` : `UZ/${i + 1}/${today.slice(0, 4)}`,
        contract_date: day(w.startDaysAgo, base),
        contract_start: day(w.startDaysAgo, base),
        contract_end: w.endInDays !== undefined ? day(-w.endInDays, base) : null,
        hourly_rate: w.hourly ?? 35,
        pit2: !ua,
        sickness_insurance: false,
        student: false,
        default_hours: 8,
        active: true,
        contract_type: 'civil_law',
        contract_sign_status: 'signed',
        created_by: userId,
      })),
  )

  // Lista płac za poprzedni miesiąc (kwoty orientacyjne)
  if (employees.length) {
    const prev = new Date(base.getFullYear(), base.getMonth() - 1, 1)
    const y = prev.getFullYear()
    const m = String(prev.getMonth() + 1).padStart(2, '0')
    const last = new Date(y, prev.getMonth() + 1, 0).getDate()
    const listId = uuid()
    const entries = employees.map((w, i) => {
      const gross = w.gross ?? 5000
      if (ua) {
        // MiSK Україна: ПДФО 18% i військовий збір 5% z pensji, ЄСВ 22% płaci pracodawca (kolumny jak w PL)
        const r = uaPayroll(gross)
        return {
          id: uuid(),
          company_id: companyId,
          payroll_list_id: listId,
          employee_id: employeeIds[i],
          contract_type: 'employment_contract',
          gross_salary: gross,
          bonuses: 0,
          other_earnings: 0,
          zus_employee: 0,
          zus_employer: r.esv,
          social_security: 0,
          health_insurance: 0,
          pit_tax: r.pdfo,
          pit_tax_advanced: r.pdfo,
          other_deductions: r.military,
          net_salary: r.net,
          costs_amount: 0,
          status: 'approved',
          created_by: userId,
        }
      }
      const social = round2(gross * 0.1371)
      const health = round2((gross - social) * 0.09)
      const pit = Math.max(0, Math.round((gross - social - 250) * 0.12 - 300))
      const net = round2(gross - social - health - pit)
      const employer = round2(gross * 0.2048)
      return {
        id: uuid(),
        company_id: companyId,
        payroll_list_id: listId,
        employee_id: employeeIds[i],
        contract_type: 'employment_contract',
        gross_salary: gross,
        bonuses: 0,
        other_earnings: 0,
        zus_employee: social,
        zus_employer: employer,
        social_security: social,
        health_insurance: health,
        pit_tax: pit,
        pit_tax_advanced: pit,
        other_deductions: 0,
        net_salary: net,
        costs_amount: 250,
        status: 'approved',
        created_by: userId,
      }
    })
    await insert(supabase, 'payroll_lists', {
      id: listId,
      company_id: companyId,
      name: ua ? `Відомість заробітної плати ${m}/${y}` : `Lista płac ${m}/${y}`,
      pay_period_start: `${y}-${m}-01`,
      pay_period_end: `${y}-${m}-${String(last).padStart(2, '0')}`,
      payment_date: `${y}-${m}-${String(last).padStart(2, '0')}`,
      status: 'approved_by_accountant',
      total_gross: round2(entries.reduce((s, e) => s + e.gross_salary, 0)),
      total_net: round2(entries.reduce((s, e) => s + e.net_salary, 0)),
      total_company_contributions: round2(entries.reduce((s, e) => s + e.zus_employer, 0)),
      created_by: userId,
    })
    await insert(supabase, 'payroll_entries', entries).catch(e => console.error((e as Error).message))
  }

  // Auta firmowe (bez przypomnień – demo niczego nie wysyła)
  const vehicleIds = ds.vehicles.map(() => uuid())
  await insert(
    supabase,
    'vehicles',
    ds.vehicles.map((v, i) => ({
      id: vehicleIds[i],
      company_id: companyId,
      registration: v.registration,
      make: v.make,
      model: v.model,
      production_year: v.year,
      vin: v.vin,
      fuel_type: v.fuel,
      initial_odometer: v.odometer,
      inspection_due_date: day(-v.inspectionInDays, base),
      oil_interval_km: 15000,
      oil_interval_months: 12,
      driver_name: v.driver,
      reminders_enabled: false,
      created_by: userId,
    })),
  )

  // Polisy: OC firmy, majątek, polisy aut (bez przypomnień – demo niczego nie wysyła)
  await insert(
    supabase,
    'insurance_policies',
    ds.policies.map(p => {
      const start = day(p.startDaysAgo, base)
      const end = p.endInDays !== undefined ? day(-p.endInDays, base) : day(-(365 - p.startDaysAgo), base)
      const perYear = p.frequency === 'annual' ? 1 : p.frequency === 'quarterly' ? 4 : 12
      return {
        id: uuid(),
        company_id: companyId,
        policy_number: p.number,
        policy_type: p.type,
        status: p.endInDays !== undefined && p.endInDays <= 30 ? 'expiring_soon' : 'active',
        insurer_name: p.insurer,
        insured_object: p.object,
        start_date: start,
        end_date: end,
        premium_amount: p.premium,
        premium_frequency: p.frequency,
        next_payment_date: perYear > 1 ? day(-30, base) : null,
        next_payment_amount: perYear > 1 ? round2(p.premium / perYear) : null,
        agent_name: p.agent ?? null,
        agent_phone: p.agent ? (ua ? '+380 00 000 70 80' : '+48 000 700 800') : null,
        agent_email: p.agent ? 'agent@ubezpieczenia-demo.example.com' : null,
        notes: p.notes ?? null,
        source: 'manual',
        reminders_enabled: false,
        payment_confirmed_at: `${start}T10:00:00Z`,
        vehicle_id: p.vehicle !== undefined ? (vehicleIds[p.vehicle] ?? null) : null,
        created_by: userId,
      }
    }),
  )

  // Umowy firmy z terminami (Moje dokumenty → Umowy); brak tabeli nie psuje demo
  if (ds.contracts?.length) {
    await insert(
      supabase,
      'company_contracts',
      ds.contracts.map(c => ({
        id: uuid(),
        company_id: companyId,
        category: c.category,
        utility: c.category === 'supplier' ? (c.utility ?? null) : null,
        title: c.title,
        counterparty_name: c.party.name,
        counterparty_nip: c.party.nip ?? null,
        contract_number: c.number,
        contract_date: day(c.startDaysAgo, base),
        valid_from: day(c.startDaysAgo, base),
        valid_to: c.endInDays !== undefined ? day(-c.endInDays, base) : null,
        amount: c.amount ?? null,
        amount_period: c.amount !== undefined ? (c.period ?? 'month') : null,
        notes: c.notes ?? null,
        created_by: userId,
      })),
    ).catch(e => console.error((e as Error).message))
  }

  // Produkcja: karty produktów, WZ od dostawców, zamówienia zakupu, niezgodności (tabele z migracji 292; brak nie psuje demo)
  if (ds.productUnits?.length || ds.purchaseOrders?.length || ds.nonconformities?.length) {
    try {
      await seedProduction(
        supabase,
        ds,
        companyId,
        userId,
        base,
        projectIds,
        purchaseRows.map(r => r.id as string),
      )
    } catch (e) {
      console.error((e as Error).message)
    }
  }

  // Historia pojazdów: auta klientów, wpisy i zdjęcia (tabele z migracji 451; brak nie psuje demo)
  if (ds.vehicleHistory?.length) {
    try {
      await seedVehicleHistory(supabase, ds, companyId, userId, base)
    } catch (e) {
      console.error((e as Error).message)
    }
  }

  // Sprzedaż z kasy fiskalnej: raporty miesięczne za poprzednie miesiące i dobowe z bieżącego
  const cashRows: Record<string, unknown>[] = []
  const thisMonth = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`
  for (const c of ds.cashReports ?? []) {
    let from: string
    let to: string
    if (c.monthsAgo) {
      const d = new Date(base.getFullYear(), base.getMonth() - c.monthsAgo, 1)
      const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      from = `${m}-01`
      to = `${m}-${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, '0')}`
    } else {
      from = to = day(c.daysAgo ?? 1, base)
      if (!from.startsWith(thisMonth)) continue
    }
    const p = prepareCashReport({
      report_type: c.monthsAgo ? 'monthly' : 'daily',
      date_from: from,
      date_to: to,
      register_number: c.register ?? null,
      report_number: c.monthsAgo ? `Raport miesięczny ${from.slice(5, 7)}/${from.slice(0, 4)}` : `Raport dobowy ${to}`,
      receipts_count: c.receipts,
      vat_breakdown: (Object.entries(c.gross) as [CashRate, number][]).map(([rate, gross]) => ({ rate, gross })),
    })
    if ('error' in p) continue
    cashRows.push({ id: uuid(), company_id: companyId, ...p.report, source: 'demo', created_by: userId })
  }
  await insert(supabase, 'cash_register_reports', cashRows).catch(e => console.error((e as Error).message))

  // MiSK Україна: zobowiązania wg kalendarza podatkowego UA (ЄП, ВЗ, ЄСВ, ПДВ, ПДФО), zapłacone z wyciągu
  if (ds.ua) {
    const income = new Map<string, number>()
    const vatByMonth = new Map<string, number>()
    for (const r of invoiceRows) {
      if (r.status !== 'issued') continue
      const m = String(r.issue_date).slice(0, 7)
      income.set(m, (income.get(m) ?? 0) + Number(r.net_total))
      vatByMonth.set(m, (vatByMonth.get(m) ?? 0) + Number(r.vat_total))
    }
    if (ds.ua.vatPayer) {
      for (const r of purchaseRows) {
        const m = String(r.issue_date).slice(0, 7)
        vatByMonth.set(m, (vatByMonth.get(m) ?? 0) - Number(r.vat_amount))
      }
    }
    const payrollGross = employees.reduce((sum, w) => sum + (w.gross ?? 5000), 0)
    const list = uaDemoObligations(ds.ua, today, { income, vat: vatByMonth, payrollGross })
    const taxTx: Record<string, unknown>[] = []
    const rows = list.map(o => {
      const id = uuid()
      if (o.paid) {
        const txId = uuid()
        taxTx.push({
          id: txId,
          company_id: companyId,
          import_id: importId,
          bank_account_id: accountId,
          booking_date: o.due_date,
          amount: -o.amount,
          currency,
          counterparty_name: o.tax_type === 'ZUS' ? 'ГУ ДПС (ЄСВ)' : 'ГУК (бюджетний рахунок)',
          title: `*;101;${nip};${o.notes}`,
          dedupe_key: `demo-${txId}`,
          status: 'new',
          matched_amount: 0,
        })
      }
      return {
        id,
        company_id: companyId,
        month: o.month,
        tax_type: o.tax_type,
        amount: o.amount,
        due_date: o.due_date,
        notes: o.notes,
        status: o.paid ? 'paid' : 'pending',
        paid_amount: o.paid ? o.amount : 0,
        approved: true,
        approved_at: `${today}T08:00:00Z`,
        sent_at: `${today}T08:00:00Z`,
      }
    })
    await insert(supabase, 'bank_transactions', taxTx).catch(e => console.error((e as Error).message))
    await insert(supabase, 'tax_obligations', rows).catch(e => console.error((e as Error).message))
    return
  }

  // Zobowiązania podatkowe: VAT i ZUS za dwa poprzednie miesiące
  const obligations: Record<string, unknown>[] = []
  for (let k = 2; k >= 1; k--) {
    const d = new Date(base.getFullYear(), base.getMonth() - k, 1)
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const salesVat =
      invoiceRows
        .filter(r => String(r.issue_date).startsWith(month) && r.status === 'issued')
        .reduce((s, r) => s + Number(r.vat_total), 0) +
      cashRows.filter(r => r.period_month === month).reduce((s, r) => s + Number(r.vat_total), 0)
    const costVat = purchaseRows
      .filter(r => String(r.issue_date).startsWith(month))
      .reduce((s, r) => s + Number(r.vat_amount), 0)
    const vatDue = Math.max(0, Math.round(salesVat - costVat))
    const paid = k === 2
    obligations.push(
      {
        id: uuid(),
        company_id: companyId,
        month,
        tax_type: 'VAT',
        amount: vatDue,
        due_date: taxDueDate('VAT', month),
        status: paid ? 'paid' : 'pending',
        paid_amount: paid ? vatDue : 0,
      },
      {
        id: uuid(),
        company_id: companyId,
        month,
        tax_type: 'ZUS',
        amount: Math.abs(ds.bankExtras.find(e => e.name === 'ZUS')?.amount ?? 1800),
        due_date: taxDueDate('ZUS', month, ds.company.legal_form),
        status: 'paid',
        paid_amount: Math.abs(ds.bankExtras.find(e => e.name === 'ZUS')?.amount ?? 1800),
      },
    )
  }
  await insert(supabase, 'tax_obligations', obligations).catch(e => console.error((e as Error).message))
}

/** Odnotowuje użycie firmy demo (żeby nie została skasowana jako nieużywana). */
export async function touchDemoCompany(companyId: string) {
  await createServiceRoleClient()
    .from('companies')
    .update({ demo_last_used_at: new Date().toISOString() })
    .eq('id', companyId)
    .eq('is_demo', true)
}

/** Wejście osoby z demo: odświeża datę użycia jej firm demo i leada (najwyżej raz na godzinę). */
export async function touchDemoUser(userId: string) {
  const supabase = createServiceRoleClient()
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  const now = new Date().toISOString()
  const { data: links } = await supabase.from('company_users').select('company_id').eq('user_id', userId)
  const ids = (links ?? []).map((r: { company_id: string }) => r.company_id)
  if (ids.length) {
    await supabase
      .from('companies')
      .update({ demo_last_used_at: now })
      .in('id', ids)
      .eq('is_demo', true)
      .lt('demo_last_used_at', hourAgo)
  }
  const { data: lead } = await supabase
    .from('demo_leads')
    .select('id, visits, last_seen_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const l = lead as { id: string; visits: number; last_seen_at: string } | null
  if (l && l.last_seen_at < hourAgo) {
    await supabase
      .from('demo_leads')
      .update({ last_seen_at: now, visits: (l.visits ?? 1) + 1 })
      .eq('id', l.id)
  }
}

/** Reset: usuwa dane firmy demo i tworzy je od nowa pod tym samym id. */
export async function resetDemoCompany(companyId: string, userId: string): Promise<{ companyId: string }> {
  const supabase = createServiceRoleClient()
  const { data: c } = await supabase
    .from('companies')
    .select('id, is_demo, demo_kind')
    .eq('id', companyId)
    .maybeSingle()
  const row = c as { is_demo?: boolean; demo_kind?: string } | null
  if (!row?.is_demo) throw new Error('To nie jest firma demo')
  const kind: DemoCompanyKind = isDemoCompanyKind(row.demo_kind) ? row.demo_kind : 'tov'
  // Firma-klient z demo biura rachunkowego wraca z tą samą rolą (księgowa) i formą opodatkowania
  const { data: link } = await supabase
    .from('company_users')
    .select('role')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  const role: DemoRole = (link as { role?: string } | null)?.role === 'accountant' ? 'accountant' : 'company_owner'
  const override = role === 'accountant' ? OFFICE_CLIENTS.find(o => o.kind === kind)?.override : undefined
  await purgeDemoCompany(companyId)
  await createDemoCompany(userId, kind, companyId, { role, override })
  return { companyId }
}

/** Nocne sprzątanie: firmy demo nieużywane od DEMO_TTL_DAYS dni znikają (lead i konto zostają). */
export async function cleanupStaleDemoCompanies(deadline?: number): Promise<{ removed: number }> {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.now() - DEMO_TTL_DAYS * 86400000).toISOString()
  const { data } = await supabase
    .from('companies')
    .select('id')
    .eq('is_demo', true)
    .lt('demo_last_used_at', limit)
    .limit(100)
  let removed = 0
  for (const r of (data ?? []) as { id: string }[]) {
    if (deadline && Date.now() > deadline) break
    await purgeDemoCompany(r.id).then(
      () => removed++,
      e => console.error('[demo cleanup]', (e as Error).message),
    )
  }
  return { removed }
}

/** Usuwa konto demo i jego firmy demo (gdy osoba zakłada prawdziwe konto na ten sam adres). */
export async function removeDemoAccount(userId: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: u } = await supabase.from('users').select('id, is_demo').eq('id', userId).maybeSingle()
  if (!(u as { is_demo?: boolean } | null)?.is_demo) return false
  const { data: links } = await supabase
    .from('company_users')
    .select('company_id, companies!inner(is_demo)')
    .eq('user_id', userId)
  for (const l of (links ?? []) as unknown as { company_id: string; companies: { is_demo: boolean } }[]) {
    if (l.companies?.is_demo) await purgeDemoCompany(l.company_id)
  }
  await supabase.from('company_users').delete().eq('user_id', userId)
  // „Moja księgowa” z demo firmy (konto przypięte do tego konta demo)
  await removeDemoAccountant(userId).catch(() => undefined)
  const { error } = await supabase.from('users').delete().eq('id', userId).eq('is_demo', true)
  if (error) throw new Error(error.message)
  return true
}

/** Dane modułów Produkcja w demo: karty produktów, WZ od dostawców, zamówienia zakupu, niezgodności. */
export async function seedProduction(
  supabase: Supa,
  ds: DemoDataset,
  companyId: string,
  userId: string,
  base: Date,
  projectIds: string[],
  purchaseIds: string[],
) {
  const year = base.getFullYear()
  const proj = (i?: number) => (i !== undefined ? (projectIds[i] ?? null) : null)
  const inv = (i?: number) => (i !== undefined ? (purchaseIds[i] ?? null) : null)

  // Karty produktów
  const unitIds = new Map<string, string>()
  const units = (ds.productUnits ?? []).map(u => {
    const id = uuid()
    unitIds.set(u.serial, id)
    return {
      id,
      company_id: companyId,
      serial_number: u.serial,
      product_name: u.product,
      project_id: proj(u.project),
      order_ref: u.orderRef ?? null,
      buyer_name: u.buyer?.name ?? null,
      status: u.status,
      produced_at: u.producedDaysAgo !== undefined ? day(u.producedDaysAgo, base) : null,
      shipped_at: u.shippedDaysAgo !== undefined ? day(u.shippedDaysAgo, base) : null,
      warranty_months: u.warrantyMonths ?? null,
      parameters: u.params.map(([name, value]) => ({ name, value })),
      created_by: userId,
    }
  })
  if (units.length) {
    await insert(supabase, 'product_units', units)
    const mats = (ds.productUnits ?? []).flatMap(u =>
      u.materials.map((m, i) => ({
        id: uuid(),
        unit_id: unitIds.get(u.serial),
        company_id: companyId,
        name: m.name,
        batch_number: m.batch,
        certificate: m.cert,
        supplier_name: m.supplier.name,
        quantity: m.qty,
        purchase_invoice_id: inv(m.purchase),
        sort_order: i,
      })),
    )
    if (mats.length) await insert(supabase, 'product_unit_materials', mats)
    const steps = (ds.productUnits ?? []).flatMap(u =>
      u.steps.map((st, i) => ({
        id: uuid(),
        unit_id: unitIds.get(u.serial),
        company_id: companyId,
        kind: st.kind,
        name: st.name,
        person: st.person ?? null,
        done_on: st.daysAgo !== undefined ? day(st.daysAgo, base) : null,
        result: st.kind === 'check' && st.daysAgo !== undefined ? (st.result ?? 'ok') : null,
        document_ref: st.doc ?? null,
        sort_order: i,
      })),
    )
    if (steps.length) await insert(supabase, 'product_unit_steps', steps)
  }

  // WZ od dostawców
  const noteRows = (ds.deliveryNotes ?? []).map(n => ({
    id: uuid(),
    company_id: companyId,
    number: n.number,
    number_key: wzKey(n.number),
    issue_date: day(n.daysAgo, base),
    supplier_name: n.supplier.name,
    supplier_nip: n.supplier.nip ?? null,
    created_by: userId,
  }))
  if (noteRows.length) await insert(supabase, 'received_delivery_notes', noteRows)

  // Zamówienia zakupu z progami zatwierdzania
  await insert(supabase, 'purchase_order_settings', {
    company_id: companyId,
    levels: DEFAULT_LEVELS,
    cost_centers: [
      'PROD – hala',
      'JAK – kontrola jakości',
      'MAG – centrum dystrybucyjne',
      'ADM – biuro',
      'SPRZ – sprzedaż',
    ],
  })
  const orderIds: string[] = []
  const orders = (ds.purchaseOrders ?? [])
    .map((o, i) => ({ o, i }))
    .sort((a, b) => b.o.daysAgo - a.o.daysAgo)
    .map(({ o, i }, n) => {
      const id = uuid()
      orderIds[i] = id
      const created = day(o.daysAgo, base)
      const lines = o.lines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, price: l.price }))
      const net = poNet(lines)
      const decided = o.status !== 'draft' && o.status !== 'to_approve'
      const note = o.note !== undefined ? noteRows[o.note] : undefined
      const afterApproval = ['ordered', 'delivered', 'closed'].includes(o.status)
      return {
        id,
        company_id: companyId,
        number: `ZZ/${n + 1}/${year}`,
        number_seq: n + 1,
        number_year: year,
        supplier_name: o.supplier.name,
        supplier_nip: o.supplier.nip ?? null,
        project_id: proj(o.project),
        cost_center: o.costCenter ?? null,
        lines,
        net_total: net,
        needed_by: o.neededInDays !== undefined ? day(-o.neededInDays, base) : null,
        required_documents: o.requiredDocs ?? null,
        status: o.status,
        approval_level: o.status === 'draft' ? null : levelFor(DEFAULT_LEVELS, net).who,
        requested_by: userId,
        requested_by_name: o.requestedBy,
        approved_by: decided ? userId : null,
        approved_by_name: decided ? (o.approvedBy ?? null) : null,
        approved_at: decided ? `${created}T12:00:00Z` : null,
        reject_reason: o.rejectReason ?? null,
        ordered_at: afterApproval ? addDays(created, 1) : null,
        delivered_at:
          o.status === 'delivered' || o.status === 'closed'
            ? ((note?.issue_date as string) ?? addDays(created, 7))
            : null,
        delivery_note_id: (note?.id as string) ?? null,
        delivery_note_number: (note?.number as string) ?? null,
        invoice_id: inv(o.invoice),
        created_at: `${created}T09:00:00Z`,
      }
    })
  if (orders.length) await insert(supabase, 'purchase_orders', orders)

  // Niezgodności i reklamacje
  const ncs = (ds.nonconformities ?? [])
    .slice()
    .sort((a, b) => b.daysAgo - a.daysAgo)
    .map((c, n) => ({
      id: uuid(),
      company_id: companyId,
      number: `NZ/${n + 1}/${year}`,
      number_seq: n + 1,
      number_year: year,
      kind: c.kind,
      title: c.title,
      description: c.description,
      party_name: c.party ?? null,
      product_unit_id: c.unit ? (unitIds.get(c.unit) ?? null) : null,
      project_id: proj(c.project),
      purchase_order_id: c.order !== undefined ? (orderIds[c.order] ?? null) : null,
      severity: c.severity,
      detected_on: day(c.daysAgo, base),
      detected_by: c.detectedBy,
      root_cause: c.rootCause ?? null,
      correction: c.correction ?? null,
      corrective_action: c.action ?? null,
      responsible: c.responsible ?? null,
      due_date: c.dueInDays !== undefined ? day(-c.dueInDays, base) : null,
      cost: c.cost ?? null,
      status: c.status,
      closed_at: c.status === 'closed' ? addDays(day(c.daysAgo, base), 6) : null,
      created_by: userId,
    }))
  if (ncs.length) await insert(supabase, 'nonconformities', ncs)
}

/** Historia pojazdów w demie: pracownicy WhatsApp (fikcyjne numery), auta, wpisy i zdjęcia z public/demo. */
export async function seedVehicleHistory(
  supabase: Supa,
  ds: DemoDataset,
  companyId: string,
  userId: string,
  base: Date,
) {
  const workers = (ds.vehicleHistoryWorkers ?? []).map(w => ({
    id: uuid(),
    company_id: companyId,
    name: w.name,
    phone: w.phone,
    active: true,
    created_by: userId,
  }))
  if (workers.length) await insert(supabase, 'vehicle_history_workers', workers)

  const vehicles: Record<string, unknown>[] = []
  const entries: Record<string, unknown>[] = []
  const photos: Record<string, unknown>[] = []
  for (const v of ds.vehicleHistory ?? []) {
    const vehicleId = uuid()
    const first = Math.max(...v.entries.map(e => e.daysAgo))
    vehicles.push({
      id: vehicleId,
      company_id: companyId,
      plate: v.plate,
      make: v.make,
      model: v.model,
      year: v.year,
      color: v.color,
      vin: v.vin ?? null,
      customer_name: v.customer.name,
      customer_phone: v.customer.phone ?? null,
      customer_email: v.customer.email ?? null,
      notes: v.notes ?? null,
      created_by: userId,
      created_at: `${day(first, base)}T09:00:00Z`,
    })
    for (const e of v.entries) {
      const entryId = uuid()
      const d = day(e.daysAgo, base)
      const worker = e.worker !== undefined ? workers[e.worker] : undefined
      const files = e.photos ?? []
      entries.push({
        id: entryId,
        company_id: companyId,
        vehicle_id: vehicleId,
        kind: e.kind,
        performed_on: d,
        mileage: e.mileage ?? null,
        description: e.description,
        products: e.products ?? null,
        price: e.price ?? null,
        invoice_number: e.invoice ?? null,
        warranty_until: e.warrantyInDays !== undefined ? day(-e.warrantyInDays, base) : null,
        next_visit_on: e.nextInDays !== undefined ? day(-e.nextInDays, base) : null,
        current_stage: files.length ? files[files.length - 1].stage : 'other',
        source: worker ? 'whatsapp' : 'app',
        worker_id: worker?.id ?? null,
        created_by: worker ? null : userId,
        created_by_name: worker?.name ?? null,
        created_at: `${d}T10:00:00Z`,
        updated_at: `${d}T10:00:00Z`,
      })
      files.forEach((f, i) =>
        photos.push({
          id: uuid(),
          company_id: companyId,
          entry_id: entryId,
          stage: f.stage,
          // Pliki demo leżą w public/demo; trasa zdjęcia przekierowuje do nich zamiast czytać magazyn
          storage_path: `${DEMO_PHOTO_PREFIX}${f.file}`,
          mime_type: 'image/svg+xml',
          bytes: null,
          created_by: userId,
          created_at: `${d}T10:0${Math.min(i, 9)}:00Z`,
        }),
      )
    }
  }
  await insert(supabase, 'vehicle_history_vehicles', vehicles)
  await insert(supabase, 'vehicle_history_entries', entries)
  if (photos.length) await insert(supabase, 'vehicle_history_photos', photos)
}
