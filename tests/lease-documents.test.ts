import { describe, expect, it } from 'vitest'
import { parseContractJson } from '@/lib/leases/read-contract'
import { fieldsFromReading, pickLease } from '@/lib/leases/documents'

const reading =
  parseContractJson(`Oto dane: {"is_lease":true,"lessor_name":" PKO Leasing S.A. ","lessor_nip":"725-17-35-694","contract_number":"25/044911","lease_type":"operating",
 "subject_kind":"vehicle","subject_name":null,"vehicle":{"make":"Toyota","model":"Proace","registration":"EL 9NT26","vin":"vf1maf2sc55613752","production_year":2025,"fuel":"diesel","passenger":false},
 "contract_date":"2025-05-20","start_date":null,"end_date":"2029-05-31","installments_count":48,"installment_net":1850.456,"initial_payment_net":20000,"buyout_net":1000,"subject_value_net":180000,"currency":"pln","notes":null}`)!

describe('odczyt umowy leasingu', () => {
  it('czyści dane z AI', () => {
    expect(reading.lessor_name).toBe('PKO Leasing S.A.')
    expect(reading.lessor_nip).toBe('7251735694')
    expect(reading.start_date).toBe('2025-05-20') // brak startu → data zawarcia
    expect(reading.installment_net).toBe(1850.46)
    expect(reading.vehicle?.vin).toBe('VF1MAF2SC55613752')
    expect(reading.currency).toBe('PLN')
  })
  it('zły JSON → null', () => {
    expect(parseContractJson('brak')).toBeNull()
  })
})

const lease = (o: Record<string, unknown>) => ({
  id: 'L',
  vehicle_id: null,
  lessor_nip: null,
  lessor_name: 'X',
  contract_number: null,
  document_id: null,
  bought_out_at: null,
  ...o,
})

describe('dokument → umowa', () => {
  it('po numerze umowy, potem po aucie, potem jedyna umowa u leasingodawcy', () => {
    const leases = [
      lease({ id: 'A', contract_number: '25/044911' }),
      lease({ id: 'B', lessor_nip: '7251735694', vehicle_id: 'V2' }),
    ]
    expect(pickLease(reading, leases, null)?.id).toBe('A')
    expect(pickLease({ ...reading, contract_number: '99/1' }, leases, 'V2')?.id).toBe('B')
    expect(pickLease({ ...reading, contract_number: null }, leases, null)?.id).toBe('B')
    expect(pickLease({ ...reading, contract_number: '99/1' }, leases, null)).toBeNull()
  })
  it('uzupełnia tylko puste pola istniejącej umowy', () => {
    const f = fieldsFromReading(
      reading,
      { lessor_name: 'PKO', installment_net: 1900, end_date: null, subject_kind: 'vehicle' },
      'V1',
    )
    expect(f.lessor_name).toBeUndefined()
    expect(f.installment_net).toBeUndefined()
    expect(f.end_date).toBe('2029-05-31')
    expect(f.subject_kind).toBeUndefined()
    const n = fieldsFromReading(reading, null, 'V1')
    expect(n).toMatchObject({
      subject_kind: 'vehicle',
      car_category: 'truck',
      emission: 'other',
      vehicle_id: 'V1',
      subject_name: 'Toyota Proace EL 9NT26',
    })
  })
})
