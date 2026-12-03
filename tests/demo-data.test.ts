import { vi, test, expect } from 'vitest'
const log: { table: string; rows: any[] }[] = []
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => ({
      insert: async (rows: any) => { log.push({ table, rows: Array.isArray(rows) ? rows : [rows] }); return { error: null } },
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
test('dane demo przechodzą walidację formularzy (VIN, NIP, rachunek, oferty, protokoły)', async () => {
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
    const cash = rows('cash_register_reports')
    if (k !== 'budowlana' && k !== 'transport' && k !== 'turystyka' && !cash.some(c => c.report_type === 'monthly')) problems.push(`${k}: brak sprzedaży z kasy`)
    for (const c of cash) if (c.status !== 'ok' || c.gross_total <= 0) problems.push(`${k} kasa ${c.date_from}: ${c.verification_note ?? 'zła kwota'}`)
    const policies = rows('insurance_policies')
    if (!policies.some(p => p.policy_type === 'oc_firm')) problems.push(`${k}: brak polisy OC firmy`)
    if (!policies.some(p => p.vehicle_id && vehicleIds.has(p.vehicle_id))) problems.push(`${k}: brak polisy auta`)
    for (const p of policies) {
      const r = cleanPolicyInput({ ...p }, true)
      if (r.error) problems.push(`${k} policy ${p.policy_number}: ${r.error}`)
      if (p.end_date < p.start_date) problems.push(`${k} policy ${p.policy_number}: koniec przed początkiem`)
      if (p.reminders_enabled !== false) problems.push(`${k} policy ${p.policy_number}: przypomnienia włączone`)
    }
    for (const m of ['insurance', 'vehicles'] as const) if ((DEMO_INFO[k].disabledModules as string[]).includes(m)) problems.push(`${k}: moduł ${m} wyłączony`)
    for (const v of rows('vehicles')) if (v.vin && !isStandardVin(v.vin)) problems.push(`${k} vehicle vin ${v.vin}`)
    for (const c of rows('companies')) if (!isValidNip(c.nip)) problems.push(`${k} company nip ${c.nip}`)
    for (const c of rows('invoice_contractors')) if (c.nip && !isValidNip(c.nip)) problems.push(`${k} contractor nip ${c.name} ${c.nip}`)
    for (const c of rows('sales_invoices')) if (c.buyer_nip && !isValidNip(c.buyer_nip)) problems.push(`${k} invoice buyer nip ${c.buyer_nip}`)
    for (const c of rows('ksef_imported_invoices')) if (!isValidNip(c.seller_nip)) problems.push(`${k} purchase seller nip ${c.seller_name} ${c.seller_nip}`)
    for (const c of rows('projects')) if (c.buyer_nip && !isValidNip(c.buyer_nip)) problems.push(`${k} project nip ${c.buyer_nip}`)
    const nips = rows('invoice_contractors').filter(c => c.nip).map(c => c.nip)
    if (new Set(nips).size !== nips.length) problems.push(`${k}: powtórzony NIP kontrahenta`)
    if (rows('companies').some(c => nips.includes(c.nip))) problems.push(`${k}: NIP firmy taki jak kontrahenta`)
    for (const a of rows('company_bank_accounts')) if (!isValidAccount(a.account_number)) problems.push(`${k} bank ${a.account_number}`)
  }
  expect(problems).toEqual([])
})

test('biuro podróży: kategorie kosztów z PKD 79.11.A, zakupy przypisane do kategorii', async () => {
  log.length = 0
  await createDemoCompany('u', 'turystyka', 'demo-x-tur')
  const rows = (t: string) => log.filter(e => e.table === t).flatMap(e => e.rows)
  const cats = rows('invoice_categories').map(c => c.name)
  expect(cats).toContain('Usługi organizatorów turystyki')
  expect(cats).toContain('Gwarancja turystyczna i TFG')
  const purchases = rows('ksef_imported_invoices')
  expect(purchases.length).toBeGreaterThan(0)
  expect(purchases.filter(p => !p.category_id)).toEqual([])
})

test('demo biura rachunkowego: 5 firm-klientów, osoba jest w nich księgową', async () => {
  log.length = 0
  const { createDemoOffice } = await import('@/lib/demo/server')
  const r = await createDemoOffice('u')
  expect(r.companyIds.length).toBe(5)
  const links = log.filter(e => e.table === 'company_users').flatMap(e => e.rows)
  expect(links.map(l => l.role)).toEqual(Array(5).fill('accountant'))
  const companies = log.filter(e => e.table === 'companies').flatMap(e => e.rows)
  expect(companies.some(c => c.tax_form === 'ryczalt' && c.ryczalt_rate === 3)).toBe(true)
})
