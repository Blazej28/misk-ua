import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import {
  contractInText,
  leaseCostLimit,
  leaseEndDate,
  leaseProgress,
  leaseTax,
  matchLeaseInvoice,
  parseLeaseInvoice,
  type LeaseInvoiceRow,
  type Lease,
} from '@/lib/leases/core'

const xml = (items: string[], extra: [string, string][] = []) =>
  `<Fa>${items.map(i => `<FaWiersz><P_7>${i}</P_7></FaWiersz>`).join('')}${extra.map(([k, v]) => `<DodatkowyOpis><Klucz>${k}</Klucz><Wartosc>${v}</Wartosc></DodatkowyOpis>`).join('')}</Fa>`

const lease = (o: Partial<Lease> = {}): Lease => ({
  id: 'L1',
  company_id: 'C',
  subject_kind: 'vehicle',
  subject_name: null,
  vehicle_id: 'V1',
  fixed_asset_id: null,
  lessor_name: 'PKO Leasing S.A.',
  lessor_nip: '7251735694',
  contract_number: '25/044911',
  lease_type: 'operating',
  start_date: '2025-06-01',
  end_date: null,
  installments_count: 48,
  installment_net: 1850,
  initial_payment_net: 20000,
  buyout_net: 1000,
  subject_value_net: 200000,
  currency: 'PLN',
  vat_deduction: '50',
  car_category: 'passenger',
  emission: 'other',
  document_id: null,
  bought_out_at: null,
  notes: null,
  ...o,
})

describe('faktura leasingowa z KSeF', () => {
  it('odczytuje ratę, numer umowy, kapitał i odsetki, pomija numer konta', () => {
    const p = parseLeaseInvoice(
      xml(
        ['Okresowa opłata leasingowa za 06-2026 zg z umową nr 25/044911'],
        [
          ['KO', 'Kapitał 1348.43 PLN, odsetki 506.29 PLN.'],
          ['RB', 'Nr rachunku bankowego: 03102010263491000181747375'],
        ],
      ),
    )
    expect(p.kind).toBe('installment')
    expect(p.capital).toBe(1348.43)
    expect(p.interest).toBe(506.29)
    expect(p.text).not.toContain('0310201026')
    expect(contractInText('25/044911', p.text)).toBe(true)
  })
  it('numer raty i rodzaje opłat', () => {
    expect(parseLeaseInvoice(xml(['Opłata leasingowa nr: 18 '])).number).toBe(18)
    expect(parseLeaseInvoice(xml(['Opłata leasingowa, rata 48 - umowa nr 112369'])).number).toBe(48)
    expect(parseLeaseInvoice(xml(['Przeniesienie własności Renault Master'])).kind).toBe('buyout')
    expect(parseLeaseInvoice(xml(['Finansowanie składki ubezpieczeniowej polisa nr GO34100357101'])).kind).toBe(
      'insurance',
    )
  })
  it('numer umowy nie pasuje wewnątrz dłuższego numeru', () => {
    expect(contractInText('112369', 'konto 1123690000')).toBe(false)
    expect(contractInText('112369', 'umowa nr 112369')).toBe(true)
    expect(contractInText('12', 'umowa 12')).toBe(false)
  })
})

describe('dopasowanie faktury do umowy i auta', () => {
  const cars = [
    { id: 'V1', registration: 'EL 9NT26', vin: null },
    { id: 'V2', registration: 'WD 5272L', vin: 'VF1MAF2SC55613752' },
  ]
  const leases = [
    { id: 'L1', vehicle_id: 'V1', lessor_nip: '7251735694', contract_number: '25/044911' },
    { id: 'L2', vehicle_id: 'V2', lessor_nip: '7251735694', contract_number: '23/020031' },
  ]
  it('po numerze umowy', () => {
    expect(
      matchLeaseInvoice(
        { seller_nip: '7251735694', text: 'Okresowa opłata leasingowa zg z umową nr 23/020031' },
        leases,
        cars,
      ),
    ).toMatchObject({ leaseId: 'L2', vehicleId: 'V2', by: 'contract' })
  })
  it('po VIN / rejestracji', () => {
    expect(
      matchLeaseInvoice(
        { seller_nip: '9570753221', text: 'Przeniesienie własności | Nr nadwozia/podwozia: VF1MAF2SC55613752' },
        leases,
        cars,
      ),
    ).toMatchObject({ leaseId: null, vehicleId: 'V2', by: 'vehicle' })
    expect(
      matchLeaseInvoice(
        { seller_nip: '7251735694', text: 'Udzielenie informacji organom - dotyczy pojazdu EL9NT26' },
        leases,
        cars,
      ),
    ).toMatchObject({ leaseId: 'L1', vehicleId: 'V1' })
  })
  it('po NIP, gdy u leasingodawcy jest jedna umowa', () => {
    expect(
      matchLeaseInvoice({ seller_nip: '7251735694', text: 'Opłata leasingowa nr: 18' }, [leases[0]], cars),
    ).toMatchObject({ leaseId: 'L1', by: 'nip' })
    expect(
      matchLeaseInvoice({ seller_nip: '7251735694', text: 'Opłata leasingowa nr: 18' }, leases, cars).leaseId,
    ).toBeNull()
    expect(
      matchLeaseInvoice({ seller_nip: '7251735694', vehicle_id: 'V2', text: 'Opłata' }, leases, cars).leaseId,
    ).toBe('L2')
  })
})

describe('postęp i podatki', () => {
  const row = (o: Partial<LeaseInvoiceRow> & { parsed: LeaseInvoiceRow['parsed'] }): LeaseInvoiceRow => ({
    id: 'i',
    invoice_number: 'X',
    issue_date: '2026-06-01',
    net_amount: 1854.72,
    gross_amount: 2281.31,
    payment_status: 'paid',
    ...o,
  })
  it('koniec umowy z liczby rat i rata wg harmonogramu', () => {
    expect(leaseEndDate(lease())).toBe('2029-06-01')
    const p = leaseProgress(lease(), [], '2026-11-29')
    expect(p.currentInstallment).toBe(18)
    expect(p.installmentsLeft).toBe(30)
    expect(p.remainingNet).toBe(30 * 1850 + 1000)
    expect(p.status).toBe('active')
    expect(leaseProgress(lease({ end_date: '2026-12-20' }), [], '2026-11-29').status).toBe('ending')
  })
  it('limit kosztów osobówki', () => {
    expect(leaseCostLimit(lease(), '2025')).toBe(150_000)
    // Umowa operacyjna sprzed 2026: od 2026 niższy limit, finansowa (auto w ewidencji ŚT) zostaje przy starym
    expect(leaseCostLimit(lease(), '2026')).toBe(100_000)
    expect(leaseCostLimit(lease({ lease_type: 'financial' }), '2026')).toBe(150_000)
    expect(leaseCostLimit(lease({ start_date: '2026-03-01' }), '2026')).toBe(100_000)
    expect(leaseCostLimit(lease({ start_date: '2026-03-01', emission: 'low' }), '2026')).toBe(150_000)
    expect(leaseCostLimit(lease({ emission: 'electric' }), '2026')).toBe(225_000)
    expect(leaseCostLimit(lease({ car_category: 'truck' }), '2026')).toBeNull()
  })
  it.skipIf(IS_UA)('część kapitałowa w proporcji limitu, odsetki w całości', () => {
    const t = leaseTax(
      lease(),
      [row({ parsed: { text: '', kind: 'installment', number: null, capital: 1000, interest: 500 } })],
      '2026',
    )
    expect(t.ratio).toBeCloseTo(100_000 / 223_000, 6)
    expect(t.year.deductible).toBe(948.43)
  })
  it('drukarka / maszyna: bez limitu, cała rata w kosztach', () => {
    const l = lease({
      subject_kind: 'it',
      subject_name: 'Drukarka Konica',
      vehicle_id: null,
      car_category: null,
      emission: null,
      subject_value_net: 300000,
    })
    expect(leaseCostLimit(l, '2026')).toBeNull()
    const t = leaseTax(
      l,
      [row({ parsed: { text: '', kind: 'installment', number: null, capital: 1000, interest: 500 } })],
      '2026',
    )
    expect(t.ratio).toBe(1)
    expect(t.year.deductible).toBe(1500)
    expect(t.hints.join(' ')).not.toContain('VAT-26')
  })
  it('umowa bez auta dopasowana po NIP nie przypina auta', () => {
    expect(
      matchLeaseInvoice(
        { seller_nip: '1111111111', text: 'Opłata leasingowa' },
        [{ id: 'L9', vehicle_id: null, lessor_nip: '1111111111', contract_number: null }],
        [],
      ),
    ).toMatchObject({ leaseId: 'L9', vehicleId: null })
  })
})
