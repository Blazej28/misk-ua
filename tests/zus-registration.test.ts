import { describe, expect, it } from 'vitest'
import { KEDU_XSD, xsdErrors } from './helpers/xsd'
import { buildKedu } from '@/lib/zus/kedu'
import {
  buildZua,
  buildZwua,
  dayAfter,
  parseAddress,
  registrationDeadline,
  sexFromPesel,
  validateRegistration,
  type RegistrationPerson,
} from '@/lib/zus/registration'

const payer = { nip: '1234563218', regon: '123456785', shortName: 'Budowa Sp. z o.o.' }
const civil: RegistrationPerson = {
  pesel: '92071312351',
  lastName: 'Nowak',
  firstName: 'Jan',
  birthDate: '1992-07-13',
  titleCode: '0411',
  address: parseAddress('Gdańsk, Myśliwska 101a / 14'),
}

describe('Zgłoszenia ZUA i ZWUA', () => {
  it('adres z jednej linii', () => {
    expect(parseAddress('Gdańsk, Myśliwska 101a / 14')).toEqual({
      postalCode: null,
      city: 'Gdańsk',
      commune: 'Gdańsk',
      street: 'Myśliwska',
      house: '101A',
      flat: '14',
    })
    expect(parseAddress('80-180 Gdańsk, ul. Kartuska 306')).toMatchObject({
      postalCode: '80180',
      city: 'Gdańsk',
      street: 'Kartuska',
      house: '306',
      flat: null,
    })
    expect(parseAddress('Skrzeszewo, Gdańska 3')).toMatchObject({ city: 'Skrzeszewo', street: 'Gdańska', house: '3' })
    expect(parseAddress('')).toBeNull()
  })

  it('płeć z PESEL, daty', () => {
    expect(sexFromPesel('92071312351')).toBe('M')
    expect(sexFromPesel('85010112348')).toBe('K')
    expect(dayAfter('2026-12-31')).toBe('2027-01-01')
    expect(registrationDeadline('2026-12-01')).toBe('2026-12-08')
  })

  it('ZUA zleceniobiorcy: bez chorobowego, NFZ, adres', () => {
    const x = buildZua({ payer, person: civil, from: '2026-12-01', nfz: '11R', filledOn: '2026-12-03' })
    expect(x).toContain('<V><p1><p1>0411</p1><p2>0</p2><p3>0</p3></p1></V>')
    expect(x).toContain('<VI><p1>2026-12-01</p1><p2>1</p2><p3>1</p3><p5>1</p5></VI>')
    expect(x).toContain('<VII><p1>2026-12-01</p1><p2>11R</p2></VII>')
    expect(x).toContain('<XI><p2>Gdańsk</p2><p3>Gdańsk</p3><p4>Myśliwska</p4><p5>101A</p5><p6>14</p6></XI>')
    expect(x).toContain('<IV><p4>M</p4></IV>')
  })

  it('ZUA pracownika z chorobowym i ZWUA od dnia po końcu umowy', () => {
    const emp = { ...civil, titleCode: '0110', citizenship: 'ukraińskie' }
    expect(buildZua({ payer, person: emp, from: '2026-12-01', nfz: '11R', filledOn: '2026-12-03' })).toContain(
      '<p4>1</p4><p5>1</p5></VI>',
    )
    const w = buildZwua({ payer, person: emp, lastDay: '2026-12-15', filledOn: '2026-12-16' })
    expect(w).toContain('<IV><p1><p1>0110</p1><p2>0</p2><p3>0</p3></p1><p2>2026-12-16</p2><p3>100</p3></IV>')
  })

  it('ZUA zleceniobiorcy z dobrowolnym chorobowym (blok VIII)', () => {
    const x = buildZua({
      payer,
      person: { ...civil, voluntarySickness: true },
      from: '2026-12-01',
      nfz: '11R',
      filledOn: '2026-12-03',
    })
    expect(x).toContain('<VIII><p5>1</p5><p6>2026-12-01</p6></VIII>')
    const r = xsdErrors(buildKedu([x]), KEDU_XSD)
    expect(r).toBeNull()
  })

  it('walidacja', () => {
    expect(validateRegistration({ payer, person: { ...civil, pesel: '' } })[0]).toContain('brak PESEL')
    expect(validateRegistration({ payer, person: civil })).toEqual([])
  })

  it('zgodne ze schematem KEDU 5.7', () => {
    const r = xsdErrors(
      buildKedu([
        buildZua({ payer, person: civil, from: '2026-12-01', nfz: '11R', filledOn: '2026-12-03' }, 1),
        buildZua(
          {
            payer,
            person: { ...civil, titleCode: '0110', citizenship: 'ukraińskie', address: null },
            from: '2026-12-01',
            nfz: '11R',
            filledOn: '2026-12-03',
          },
          2,
        ),
        buildZwua({ payer, person: civil, lastDay: '2026-12-15', filledOn: '2026-12-16' }, 3),
      ]),
      KEDU_XSD,
    )
    expect(r).toBeNull()
  })
})

import type { SupabaseClient } from '@supabase/supabase-js'
import { collectRegistrations } from '@/lib/zus/registration-data'

function fake(tables: Record<string, unknown[]>): SupabaseClient {
  const q = (rows: unknown[]) => {
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order', 'range']) chain[m] = () => chain
    chain.then = (res: (v: { data: unknown[] }) => unknown) => Promise.resolve({ data: rows }).then(res)
    return chain
  }
  return { from: (t: string) => q(tables[t] ?? []) } as unknown as SupabaseClient
}

describe('Osoby do zgłoszeń z Kadr', () => {
  it('początek i koniec umów w miesiącu, student pominięty', async () => {
    const sb = fake({
      attendance_workers: [
        {
          id: 'w1',
          first_name: 'Jan',
          last_name: 'Nowak',
          pesel: '92071312351',
          birth_date: '1992-07-13',
          address: 'Gdańsk, Długa 5',
          citizenship: 'UA',
          contract_type: 'civil_law',
          contract_start: '2026-12-02',
          contract_end: '2026-12-20',
        },
        {
          id: 'w2',
          first_name: 'Ola',
          last_name: 'Student',
          pesel: '06280712341',
          birth_date: '2006-08-07',
          student: true,
          contract_type: 'civil_law',
          contract_start: '2026-12-05',
        },
        {
          id: 'w3',
          first_name: 'Stary',
          last_name: 'Kontrakt',
          pesel: '92071312351',
          contract_type: 'civil_law',
          contract_start: '2026-01-02',
        },
      ],
      employees: [
        {
          id: 'e1',
          first_name: 'Ewa',
          last_name: 'Kowalska',
          pesel: '85010112348',
          city: 'Gdynia',
          street_address: 'Morska 10/2',
          postal_code: '81-001',
          contract_type: 'employment_contract',
          hire_date: '2026-12-01',
        },
      ],
      employment_contracts: [],
    })
    const items = await collectRegistrations(sb, 'x', '2026-12')
    expect(items.map(i => `${i.kind}:${i.person.lastName}:${i.date}`)).toEqual([
      'zua:Kowalska:2026-12-01',
      'zua:Nowak:2026-12-02',
      'zwua:Nowak:2026-12-20',
    ])
    expect(items[0].person).toMatchObject({
      titleCode: '0110',
      address: { postalCode: '81001', city: 'Gdynia', street: 'Morska', house: '10', flat: '2' },
    })
    expect(items[1].person.citizenship).toBe('Ukraina')
    expect(items[2].deadline).toBe('2026-12-27')
  })
})
