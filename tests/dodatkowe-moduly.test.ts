import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'
import { withPackageRpc } from './helpers/package-rpc'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/billing/seller', () => ({ billingCompany: async () => ({ id: 'wystawca' }) }))
vi.mock('@/lib/office-commission/server', async original => ({
  ...(await original<typeof import('@/lib/office-commission/server')>()),
  verifiedOfficeIds: async () => new Map(),
}))
vi.mock('@/lib/referral-program/server', () => ({ referralDeductionsFor: async () => null }))

import {
  ADDON_INCLUDED_IN,
  addonStatus,
  DEFAULT_MODULE_PLANS as PLANS,
  modulePriceList,
  modulePricing,
  addMonths,
  addonPaidFrom,
  addonsPrice,
  addonTrialUntil,
  billableAddons,
  isAddonFor,
} from '@/lib/modules/addons'
import { acceptAddon, blockedAddons, runAddonTrials, syncAddons } from '@/lib/modules/addons-server'
import { MODULE_KEYS } from '@/lib/modules'
import { preparePackageInvoices } from '@/lib/service-panel/packages'

const today = new Date().toISOString().slice(0, 10)
const row = (over: Record<string, unknown> = {}) => ({
  company_id: 'F',
  module_key: 'warehouse',
  trial_until: '2027-02-28',
  accepted_at: '2027-02-01T10:00:00Z',
  paid_from: '2027-03-01',
  ended_at: null,
  reminded_at: null,
  ...over,
})
const rows = () => db.tables.misk_company_addons as ReturnType<typeof row>[]

beforeEach(() => {
  db = withPackageRpc(new ChaosDb())
  db.unique('misk_package_invoices', ['company_id', 'month'])
  db.unique('misk_company_addons', ['company_id', 'module_key'])
  db.tables.companies = [
    {
      id: 'F',
      name: 'Firma F',
      nip: '1234563218',
      city: 'Łódź',
      is_demo: false,
      created_at: '2026-01-01',
      deleted_at: null,
    },
  ]
  db.tables.misk_packages = [
    { code: 'start', name: 'Start', price_net: 0, yearly_months: 12, sort: 10, active: true },
    { code: 'firma_plus', name: 'Mały biznes', price_net: 299, yearly_months: 12, sort: 30, active: true },
  ]
  db.tables.misk_company_addons = []
})

describe('cennik dodatkowych modułów', () => {
  it('42 zł za moduł, 3 za 100 zł, 5 za 150 zł, dalej najtańszy podział', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 8, 10].map(addonsPrice)).toEqual([0, 42, 84, 100, 142, 150, 192, 250, 300])
  })
  it('każdy kolejny moduł kosztuje, żaden zestaw nie jest droższy od osobnych', () => {
    for (let n = 1; n < 25; n++) {
      expect(addonsPrice(n)).toBeGreaterThan(addonsPrice(n - 1))
      expect(addonsPrice(n)).toBeLessThanOrEqual(n * 42)
    }
  })
  it.skipIf(IS_UA)('moduły z pakietu i podstawowe nie są dodatkowe; Premium ma wszystko w cenie', () => {
    expect(isAddonFor('warehouse', 'firma', PLANS)).toBe(true)
    expect(isAddonFor('warehouse', 'firma_plus', PLANS)).toBe(false)
    expect(isAddonFor('hr', 'start', PLANS)).toBe(false)
    expect(isAddonFor('offers', 'start', PLANS)).toBe(false)
    expect(isAddonFor('wz_received', 'start', PLANS)).toBe(false)
    expect(isAddonFor('tenders', 'start', PLANS)).toBe(true)
    expect(isAddonFor('tenders', 'mala_spolka', PLANS)).toBe(true)
    expect(
      MODULE_KEYS.filter(k => isAddonFor(k, 'firma_pro', PLANS) || isAddonFor(k, 'wlasna_ksiegowa', PLANS)),
    ).toEqual([])
    expect(Object.keys(ADDON_INCLUDED_IN).every(k => (MODULE_KEYS as string[]).includes(k))).toBe(true)
  })
})

describe('oznaczenia płatne / darmowe', () => {
  it.skipIf(IS_UA)(
    'przechowalnia opon, detailing i myjnia oraz wizyty są płatne, Oferty i WZ od dostawców darmowe, Kadry w pakiecie',
    () => {
      expect(['tire_storage', 'vehicle_history', 'bookings'].map(k => modulePricing(k as never, PLANS))).toEqual(
        Array(3).fill('paid'),
      )
      expect(modulePricing('offers', PLANS)).toBe('free')
      expect(modulePricing('wz_received', PLANS)).toBe('free')
      expect(modulePricing('wz', PLANS)).toBe('paid')
      expect(modulePricing('hr', PLANS)).toBe('package')
      const list = modulePriceList(PLANS)
      expect(list.paid.flatMap(g => g.modules)).toHaveLength(Object.keys(ADDON_INCLUDED_IN).length)
      expect(list.paid.find(g => g.title === 'W cenie pakietu Premium')?.modules).toContain('Przechowalnia opon')
      // Nowy moduł trafia tu dopiero po decyzji, czy jest darmowy
      expect(list.free).toEqual([
        'Alerty o zmianach w przepisach',
        'Informacja o aplikacji na dokumentach',
        'Kasa fiskalna',
        'MiSKa',
        'Oferty',
        'Program polecający',
        'WZ od dostawców',
      ])
    },
  )
  it('stan modułu w firmie', () => {
    const item = (state: 'trial' | 'paid' | 'ended', trial_until: string) => ({ key: 'warehouse', state, trial_until })
    const st = (on: boolean, items: ReturnType<typeof item>[], offered = ['warehouse']) =>
      addonStatus('warehouse', on, { offered, items }, '2027-03-10')
    expect(st(false, [])).toBe('offer')
    expect(st(false, [item('ended', '2027-02-28')])).toBe('consent')
    expect(st(false, [item('ended', '2027-04-28')])).toBe('offer')
    expect(st(true, [item('trial', '2027-04-28')])).toBe('trial')
    expect(st(true, [item('paid', '2027-02-28')])).toBe('active')
    expect(st(true, [])).toBe('free')
    expect(st(false, [], [])).toBe('free')
  })
})

describe('terminy', () => {
  it('2 miesiące od włączenia, nie krócej niż okres próbny programu', () => {
    expect(addonTrialUntil('2026-12-31', null)).toBe('2027-02-28')
    expect(addonTrialUntil('2026-12-28', '2027-03-15')).toBe('2027-03-15')
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28')
  })
  it('opłata od pierwszego pełnego miesiąca po darmowym okresie', () => {
    expect(addonPaidFrom('2027-02-28', '2027-01-10')).toBe('2027-03-01')
    expect(addonPaidFrom('2027-03-01', '2027-01-10')).toBe('2027-03-01')
    expect(addonPaidFrom('2027-02-28', '2027-05-01')).toBe('2027-06-01')
  })
  it.skipIf(IS_UA)('do faktury tylko moduły ze zgodą, po darmowym okresie, spoza pakietu', () => {
    expect(billableAddons([row()], '2027-02', 'start', PLANS)).toEqual([])
    expect(billableAddons([row()], '2027-03', 'start', PLANS)).toEqual(['warehouse'])
    expect(billableAddons([row()], '2027-03', 'firma_plus', PLANS)).toEqual([])
    expect(billableAddons([row({ accepted_at: null, paid_from: null })], '2027-03', 'start', PLANS)).toEqual([])
    expect(billableAddons([row({ ended_at: '2027-03-10' })], '2027-03', 'start', PLANS)).toEqual(['warehouse'])
    expect(billableAddons([row({ ended_at: '2027-03-10' })], '2027-04', 'start', PLANS)).toEqual([])
  })
})

describe('włączanie i zgoda', () => {
  it.skipIf(IS_UA)('nowy moduł dostaje darmowy okres, Kadry nie; ponowne włączenie nie przedłuża', async () => {
    await syncAddons('F', ['warehouse', 'hr'], [])
    expect(rows().map(r => r.module_key)).toEqual(['warehouse'])
    const until = rows()[0].trial_until
    expect(until).toBe(addMonths(today, 2))
    await syncAddons('F', [], ['warehouse'])
    expect(rows()[0].ended_at).toBe(today)
    await syncAddons('F', ['warehouse'], [])
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ trial_until: until, ended_at: null })
  })
  it.skipIf(IS_UA)('po wykorzystanym darmowym okresie potrzebna zgoda; demo i biuro nie płacą', async () => {
    db.tables.misk_company_addons = [row({ trial_until: '2026-01-31', ended_at: '2026-02-01', accepted_at: null })]
    expect(await blockedAddons('F', ['warehouse'])).toEqual({ consent: ['warehouse'], locked: [] })
    db.tables.office_commission_offices = [{ company_id: 'F', status: 'verified' }]
    expect(await blockedAddons('F', ['warehouse'])).toEqual({ consent: [], locked: [] })
  })
  it.skipIf(IS_UA)('zgoda zapisuje pierwszy płatny miesiąc', async () => {
    await syncAddons('F', ['warehouse'], [])
    const r = await acceptAddon('F', 'warehouse', 'U')
    expect(r).toEqual({ paid_from: addonPaidFrom(rows()[0].trial_until, today) })
    expect(rows()[0]).toMatchObject({ accepted_by: 'U' })
  })
})

describe('koniec darmowego okresu', () => {
  const later = Date.now() + 60_000
  it.skipIf(IS_UA)(
    'najpierw przypomnienie, wyłączenie najwcześniej po 7 dniach, zgoda zatrzymuje wyłączenie',
    async () => {
      const off = vi.fn(async () => true)
      db.tables.misk_company_addons = [
        row({ trial_until: '2027-02-28', accepted_at: null, paid_from: null }),
        row({ module_key: 'projects' }),
      ]
      expect(await runAddonTrials(later, off, '2027-02-01')).toEqual({ reminded: 0, ended: 0 })
      expect(await runAddonTrials(later, off, '2027-02-26')).toEqual({ reminded: 1, ended: 0 })
      expect(rows()[0]).toMatchObject({ reminded_at: '2027-02-26', trial_until: '2027-03-05' })
      expect(await runAddonTrials(later, off, '2027-03-04')).toEqual({ reminded: 0, ended: 0 })
      expect(off).not.toHaveBeenCalled()
      expect(await runAddonTrials(later, off, '2027-03-05')).toEqual({ reminded: 0, ended: 1 })
      expect(off.mock.calls).toEqual([['F', 'warehouse']])
      expect(rows()[0].ended_at).toBe('2027-03-05')
    },
  )
  it('firma z pakietem, w którym moduł jest w cenie, nic nie traci', async () => {
    db.tables.misk_company_packages = [{ company_id: 'F', package_code: 'firma_plus', since: '2027-01-01' }]
    db.tables.misk_company_addons = [row({ accepted_at: null, paid_from: null })]
    expect(await runAddonTrials(later, async () => true, '2027-03-10')).toEqual({ reminded: 0, ended: 0 })
  })
})

describe('faktura', () => {
  it.skipIf(IS_UA)('firma na pakiecie Start dostaje jedną pozycję za moduły w cenie zestawu', async () => {
    db.tables.misk_company_addons = ['warehouse', 'projects', 'tenders'].map(module_key => row({ module_key }))
    const r = await preparePackageInvoices('2027-03', 'op')
    expect(r).toMatchObject({ created: [{ company: 'Firma F', amount: 100 }] })
  })
  it('w darmowym okresie nie ma faktury', async () => {
    db.tables.misk_company_addons = [row()]
    expect(await preparePackageInvoices('2027-02', 'op')).toMatchObject({ created: [] })
  })
})
