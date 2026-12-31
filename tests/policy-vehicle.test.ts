import { describe, expect, it } from 'vitest'
import { matchPolicyVehicle, parsePolicyVehicle, resolvePolicyVehicleId } from '@/lib/vehicles/policy-vehicle'

const RENAULT =
  'Pojazd RENAULT MASTER DCI 125 EURO 5, nr rej. WD5272L, VIN VF1MAF2SC55613752; zakres: OC posiadacza pojazdu oraz dodatkowo NNW kierowcy i pasażerów (5 000 PLN)'
const VITO =
  'Pojazd MERCEDES-BENZ 116 Vito, furgon, rok produkcji 2020, nr rej. DW2LC08, VIN W1V44770313804959; OC posiadaczy pojazdów mechanicznych'
const VOLVO = 'Pojazd VOLVO XC90 T6, nr rej. GD4M648, VIN YV4A22PL3H1107802; OC komunikacyjne oraz Zielona Karta'
const OC_FIRMY = 'Odpowiedzialność cywilna w związku z prowadzoną działalnością lub posiadanym mieniem (OC ogólne)'

const vehicles = [
  { id: 'renault', registration: 'WD 5272L', vin: 'VF1MAF2SC55613752' },
  { id: 'volvo', registration: 'GD 4M648', vin: null },
  { id: 'megane', registration: 'GST 49699', vin: null },
]

describe('odczyt auta z polisy', () => {
  it('numer rejestracyjny, VIN, marka, model i rok', () => {
    expect(parsePolicyVehicle(RENAULT)).toEqual({
      registration: 'WD 5272L',
      vin: 'VF1MAF2SC55613752',
      make: 'RENAULT',
      model: 'MASTER DCI 125 EURO 5',
      production_year: null,
    })
    expect(parsePolicyVehicle(VITO)).toEqual({
      registration: 'DW 2LC08',
      vin: 'W1V44770313804959',
      make: 'MERCEDES-BENZ',
      model: '116 Vito',
      production_year: 2020,
    })
    expect(parsePolicyVehicle('Samochód osobowy Skoda Octavia nr rejestracyjny: WX 12345').make).toBe('Skoda')
  })
  it('OC firmy nie ma danych auta', () => {
    expect(parsePolicyVehicle(OC_FIRMY)).toEqual({
      registration: null,
      vin: null,
      make: null,
      model: null,
      production_year: null,
    })
    expect(parsePolicyVehicle('nr rej.: brak').registration).toBeNull()
  })
})

describe('dopasowanie polisy do auta', () => {
  it('po VIN i po numerze rejestracyjnym', () => {
    expect(matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: RENAULT }, vehicles)).toMatchObject({
      kind: 'matched',
      vehicleId: 'renault',
      by: 'vin',
    })
    expect(matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: VOLVO }, vehicles)).toMatchObject({
      kind: 'matched',
      vehicleId: 'volvo',
      by: 'registration',
    })
    expect(matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: 'Toyota GST49699' }, vehicles)).toMatchObject({
      kind: 'matched',
      vehicleId: 'megane',
    })
  })
  it('auta nie ma w kartotece → można je dodać z polisy', () => {
    const m = matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: VITO }, vehicles)
    expect(m.kind).toBe('missing')
  })
  it('ten sam numer, inny VIN → to nie to auto', () => {
    const m = matchPolicyVehicle(
      { policy_type: 'oc_auto', insured_object: 'nr rej. WD5272L, VIN WVWZZZ1KZAW000001' },
      vehicles,
    )
    expect(m.kind).toBe('missing')
  })
  it('dwa auta z tym samym numerem → wybór', () => {
    const m = matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: 'nr rej. GD4M648' }, [
      ...vehicles,
      { id: 'volvo2', registration: 'GD4M648', vin: null },
    ])
    expect(m).toMatchObject({ kind: 'ambiguous', candidateIds: ['volvo', 'volvo2'] })
  })
  it('zarchiwizowane auto ustępuje aktywnemu', () => {
    const m = matchPolicyVehicle({ insured_object: 'nr rej. GD4M648' }, [
      { id: 'old', registration: 'GD4M648', vin: null, archived_at: '2025-01-01' },
      ...vehicles,
    ])
    expect(m).toMatchObject({ kind: 'matched', vehicleId: 'volvo' })
  })
  it('OC firmy nie dotyczy pojazdu, OC auta bez danych → wybór ręczny', () => {
    expect(matchPolicyVehicle({ policy_type: 'oc_firm', insured_object: OC_FIRMY }, vehicles).kind).toBe(
      'not_applicable',
    )
    expect(matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: null }, vehicles).kind).toBe('manual')
  })
})

describe('kto decyduje o aucie', () => {
  const matched = matchPolicyVehicle({ policy_type: 'oc_auto', insured_object: RENAULT }, vehicles)
  it('auto z polisy nie da się zmienić', () => {
    expect(resolvePolicyVehicleId(matched, null)).toEqual({ vehicleId: 'renault' })
    expect(resolvePolicyVehicleId(matched, 'renault', 'volvo').error).toBeTruthy()
    expect(resolvePolicyVehicleId(matched, 'renault', null).error).toBeTruthy()
  })
  it('wybór ręczny tylko spośród pasujących aut albo bez danych', () => {
    const amb = { kind: 'ambiguous' as const, candidateIds: ['a', 'b'], parsed: parsePolicyVehicle('') }
    expect(resolvePolicyVehicleId(amb, null, 'b')).toEqual({ vehicleId: 'b' })
    expect(resolvePolicyVehicleId(amb, null, 'c').error).toBeTruthy()
    expect(resolvePolicyVehicleId(amb, 'c')).toEqual({ vehicleId: null })
    expect(resolvePolicyVehicleId({ kind: 'manual' }, 'x')).toEqual({ vehicleId: 'x' })
    expect(resolvePolicyVehicleId({ kind: 'not_applicable' }, null, 'x').error).toBeTruthy()
  })
})
