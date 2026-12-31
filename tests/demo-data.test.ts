import { isValidEdrpou, isValidRnokpp } from '@/lib/country/ua'
import { nextWorkingDay, uaPaymentsDueIn } from '@/lib/country/ua/calendar'
import { getVatRate } from '@/lib/invoicing/vat'
import { vi, test, expect } from 'vitest'
const log: { table: string; rows: any[]; statuses?: unknown[] }[] = []
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => ({
      insert: async (rows: any) => {
        const list = Array.isArray(rows) ? rows : [rows]
        log.push({ table, rows: list, statuses: list.map((r: any) => r.status) })
        return { error: null }
      },
      // Zmiana wierszy już zapisanych (np. wystawienie faktur demo po dodaniu pozycji)
      update: (patch: Record<string, unknown>) => ({
        in: async (col: string, ids: unknown[]) => {
          log.push({ table: `${table}:update`, rows: [{ patch, col, ids }] })
          for (const e of log)
            if (e.table === table) for (const r of e.rows) if (ids.includes(r[col])) Object.assign(r, patch)
          return { error: null }
        },
      }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    }),
  }),
}))
import { createDemoCompany } from '@/lib/demo/server'
import { offerFieldsFromBody, isStandardVin } from '@/lib/invoicing/offers'
import { protocolFieldsFromBody } from '@/lib/invoicing/work-protocols'
import { isValidNip, isValidAccount } from '@/lib/invoicing/validators'
import { cleanPolicyInput } from '@/lib/insurance/policy-input'
import { DEMO_INFO, DEMO_KINDS, isDemoCompanyKind } from '@/lib/demo/kinds'

test('demo biura rachunkowego: 3 firmy-klienci, osoba jest w nich księgową', async () => {
  log.length = 0
  const { createDemoOffice } = await import('@/lib/demo/server')
  const r = await createDemoOffice('u')
  expect(r.companyIds.length).toBe(3)
  const links = log.filter(e => e.table === 'company_users').flatMap(e => e.rows)
  expect(links.map(l => l.role)).toEqual(Array(3).fill('accountant'))
  const companies = log.filter(e => e.table === 'companies').flatMap(e => e.rows)
  // ФОП 3 групи: ставка єдиного податку 3%
  expect(companies.some(c => c.ryczalt_rate === 3)).toBe(true)
})

test('faktury demo: pozycje dodane, zanim faktura jest wystawiona (strażnik z migracji 372)', async () => {
  for (const k of DEMO_KINDS.filter(isDemoCompanyKind)) {
    log.length = 0
    await createDemoCompany('u', k, 'demo-y-' + k)
    const at = (t: string) => log.findIndex(e => e.table === t)
    const invoices = log.filter(e => e.table === 'sales_invoices').flatMap(e => e.rows)
    const inserted = log.find(e => e.table === 'sales_invoices')!
    // w chwili zapisu pozycji żadna faktura nie była wystawiona: insert ze szkicami, wystawienie dopiero po pozycjach
    const issue = log.find(e => e.table === 'sales_invoices:update')
    expect(at('sales_invoices'), k).toBeLessThan(at('sales_invoice_items'))
    if (invoices.some(r => r.status === 'issued')) {
      expect(issue, k).toBeTruthy()
      expect(at('sales_invoice_items'), k).toBeLessThan(at('sales_invoices:update'))
      expect(issue!.rows[0].patch, k).toEqual({ status: 'issued' })
    }
    expect(
      inserted.statuses!.every(st => st === 'draft'),
      k,
    ).toBe(true)
  }
})

const validTaxId = (v: string | null | undefined) => !!v && (isValidEdrpou(v) || isValidRnokpp(v))

test('MiSK Україна: do wyboru 3 firmy i biuro', () => {
  expect(DEMO_KINDS).toEqual(['fop2', 'fop3', 'tov', 'biuro'])
})

test('dane demo UA przechodzą walidację (ЄДРПОУ/РНОКПП, IBAN UA, UAH, oferty, polisy)', async () => {
  const problems: string[] = []
  for (const k of DEMO_KINDS.filter(isDemoCompanyKind)) {
    log.length = 0
    await createDemoCompany('u', k, 'demo-x-' + k)
    const rows = (t: string) => log.filter(e => e.table === t).flatMap(e => e.rows)
    for (const o of rows('sales_offers')) {
      const r = offerFieldsFromBody({ ...o }) as any
      if (r.error) problems.push(`${k} offer ${o.number}: ${r.error}`)
      if (o.vehicle?.vin && !isStandardVin(o.vehicle.vin)) problems.push(`${k} offer ${o.number} vin ${o.vehicle.vin}`)
    }
    for (const p of rows('work_protocols')) {
      const r = protocolFieldsFromBody({ ...p }) as any
      if (r.error) problems.push(`${k} protocol ${p.number}: ${r.error}`)
    }
    const vehicleIds = new Set(rows('vehicles').map(v => v.id))
    if (!vehicleIds.size) problems.push(`${k}: brak aut firmowych`)
    const policies = rows('insurance_policies')
    if (!policies.some(p => p.policy_type === 'oc_firm')) problems.push(`${k}: brak polisy OC firmy`)
    if (!policies.some(p => p.vehicle_id && vehicleIds.has(p.vehicle_id))) problems.push(`${k}: brak polisy auta`)
    for (const p of policies) {
      const r = cleanPolicyInput({ ...p }, true)
      if (r.error) problems.push(`${k} policy ${p.policy_number}: ${r.error}`)
      if (p.end_date < p.start_date) problems.push(`${k} policy ${p.policy_number}: koniec przed początkiem`)
      if (p.reminders_enabled !== false) problems.push(`${k} policy ${p.policy_number}: przypomnienia włączone`)
    }
    for (const m of ['insurance', 'vehicles'] as const)
      if ((DEMO_INFO[k].disabledModules as string[]).includes(m)) problems.push(`${k}: moduł ${m} wyłączony`)
    for (const v of rows('vehicles')) if (v.vin && !isStandardVin(v.vin)) problems.push(`${k} vehicle vin ${v.vin}`)
    const company = rows('companies')[0]
    if (k === 'tov' ? !isValidEdrpou(company.nip) : !isValidRnokpp(company.nip))
      problems.push(`${k} company id ${company.nip}`)
    for (const c of rows('invoice_contractors'))
      if (!validTaxId(c.nip)) problems.push(`${k} contractor ${c.name} ${c.nip}`)
    for (const c of rows('ksef_imported_invoices'))
      if (!validTaxId(c.seller_nip)) problems.push(`${k} purchase seller ${c.seller_name} ${c.seller_nip}`)
    for (const c of rows('projects'))
      if (c.buyer_nip && !validTaxId(c.buyer_nip)) problems.push(`${k} project ${c.buyer_nip}`)
    const ids = rows('invoice_contractors').map(c => c.nip)
    if (new Set(ids).size !== ids.length) problems.push(`${k}: powtórzony kod kontrahenta`)
    for (const a of rows('company_bank_accounts'))
      if (!isValidAccount(a.account_number) || !a.account_number.startsWith('UA') || a.account_number.length !== 29)
        problems.push(`${k} bank ${a.account_number}`)
    for (const t of [
      'sales_invoices',
      'bank_transactions',
      'ksef_imported_invoices',
      'sales_offers',
      'invoice_products',
      'company_bank_accounts',
    ])
      for (const r of rows(t)) if (r.currency !== 'UAH') problems.push(`${k} ${t}: waluta ${r.currency}`)
    for (const r of rows('sales_invoices')) {
      if (r.ksef_number) problems.push(`${k} invoice ${r.number}: numer KSeF`)
      if (r.buyer_country !== 'UA') problems.push(`${k} invoice ${r.number}: kraj ${r.buyer_country}`)
    }
    // Stawki UA: getVatRate nie może spaść na domyślne 23%
    for (const r of rows('sales_invoice_items'))
      if (getVatRate(r.vat_rate).code !== r.vat_rate) problems.push(`${k} vat ${r.vat_rate}`)
    for (const r of rows('sales_invoices'))
      if (company.vat_payer === false && r.vat_total !== 0) problems.push(`${k} неплатник ПДВ z ПДВ ${r.number}`)
    if (rows('cash_register_reports').length) problems.push(`${k}: raporty kasy fiskalnej PL`)
    const obligations = rows('tax_obligations')
    if (!obligations.length) problems.push(`${k}: brak zobowiązań`)
    if (!obligations.some(o => o.status === 'pending')) problems.push(`${k}: brak zobowiązań do zapłaty`)
    for (const o of obligations) {
      if (!(o.amount > 0)) problems.push(`${k} ${o.notes}: kwota ${o.amount}`)
      const wd = new Date(o.due_date + 'T12:00:00Z').getUTCDay()
      if (wd === 0 || wd === 6) problems.push(`${k} ${o.notes}: termin w weekend ${o.due_date}`)
      if (!/[А-ЯІЇЄҐа-яіїєґ]/.test(o.notes)) problems.push(`${k}: opis zobowiązania nie po ukraińsku`)
    }
    for (const e of rows('employees'))
      if (!/^[a-z.]+@example\.com$/.test(e.email)) problems.push(`${k} e-mail ${e.email}`)
  }
  expect(problems).toEqual([])
})

test('ФОП 2 групи: bez ПДВ, єдиний податок i військовий збір co miesiąc', async () => {
  log.length = 0
  await createDemoCompany('u', 'fop2', 'demo-x-fop2')
  const rows = (t: string) => log.filter(e => e.table === t).flatMap(e => e.rows)
  expect(rows('companies')[0].vat_payer).toBe(false)
  const notes = rows('tax_obligations').map(o => o.notes as string)
  expect(notes.some(n => n.startsWith('Єдиний податок'))).toBe(true)
  expect(notes.some(n => n.startsWith('Військовий збір'))).toBe(true)
  expect(notes.some(n => n.startsWith('ПДВ'))).toBe(false)
  expect(
    rows('tax_obligations')
      .filter(o => o.notes.startsWith('Єдиний податок'))
      .every(o => o.amount === 1729.4),
  ).toBe(true)
})

test('ФОП 3 групи з ПДВ: 3% ryczałtu, ПДВ w kalendarzu', async () => {
  log.length = 0
  await createDemoCompany('u', 'fop3', 'demo-x-fop3')
  const rows = (t: string) => log.filter(e => e.table === t).flatMap(e => e.rows)
  const c = rows('companies')[0]
  expect(c.vat_payer).toBe(true)
  expect(c.ryczalt_rate).toBe(3)
  expect(rows('tax_obligations').some(o => o.tax_type === 'VAT')).toBe(true)
})

test('kalendarz UA: terminy i przesunięcie z weekendu', () => {
  expect(nextWorkingDay('2026-12-19')).toBe('2026-12-21') // sobota → poniedziałek
  expect(nextWorkingDay('2026-12-21')).toBe('2026-12-21')
  const fop3 = uaPaymentsDueIn({ kind: 'fop', group: 3, vatPayer: true, employees: false }, 2026, 11)
  // 3 kw. 2026: 30.09 + 50 dni = 19.11 (czwartek)
  expect(fop3.filter(d => d.kind === 'single_tax')).toEqual([
    expect.objectContaining({ due: '2026-11-19', period: '2026-Q3' }),
  ])
  // ПДВ za październik: deklaracja 20.11, zapłata +10 dni = 30.11 (poniedziałek)
  expect(fop3.filter(d => d.kind === 'vat')).toEqual([
    expect.objectContaining({ due: '2026-11-30', period: '2026-10' }),
  ])
  const fop2 = uaPaymentsDueIn({ kind: 'fop', group: 2, vatPayer: false, employees: false }, 2026, 1)
  expect(fop2.map(d => d.kind).sort()).toEqual(['esv_self', 'military_fop', 'single_tax'])
  expect(fop2.find(d => d.kind === 'esv_self')?.period).toBe('2025-Q4')
})

test('demo biura rachunkowego: 3 firmy-klienci (ФОП 2, ФОП 3, ТОВ), osoba jest w nich księgową', async () => {
  log.length = 0
  const { createDemoOffice } = await import('@/lib/demo/server')
  const r = await createDemoOffice('u')
  expect(r.companyIds.length).toBe(3)
  const links = log.filter(e => e.table === 'company_users').flatMap(e => e.rows)
  expect(links.map(l => l.role)).toEqual(Array(3).fill('accountant'))
  const companies = log.filter(e => e.table === 'companies').flatMap(e => e.rows)
  expect(companies.map(c => c.demo_kind).sort()).toEqual(['fop2', 'fop3', 'tov'])
})
