import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDraEmployer, buildKedu, buildRca, validateEmployerInput, workerContributions, type DraEmployerInput } from '@/lib/zus/kedu'
import { buildZua, buildZwua, buildZza, validateRegistration, type RegistrationPerson } from '@/lib/zus/registration'
import { fpReliefActive, personId } from '@/lib/zus/person-fields'

const XSD = join(__dirname, 'fixtures', 'kedu', 'kedu_5_6.xsd')
function xmllint(xml: string): string | null {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' })
  } catch {
    return null
  }
  const f = join(mkdtempSync(join(tmpdir(), 'kedu-')), 'x.xml')
  writeFileSync(f, xml)
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', XSD, f], { stdio: 'pipe' })
    return 'ok'
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e)
  }
}

const payer = { nip: '1234563218', regon: '123456785', shortName: 'Budowa Sp. z o.o.' }

describe('Pola ZUS w Kadrach', () => {
  it('ulga w FP i FGŚP do miesiąca włącznie', () => {
    expect(fpReliefActive('after_parental', '2027-03-31', '2027-03')).toBe(true)
    expect(fpReliefActive('after_parental', '2027-03-31', '2027-04')).toBe(false)
    expect(fpReliefActive(null, '2027-03-31', '2027-01')).toBe(false)
  })

  it('PESEL albo dokument', () => {
    expect(personId({ pesel: '85021512345' })).toEqual({ type: 'P', number: '85021512345' })
    expect(personId({ pesel: '', id_doc_type: '2', id_doc_number: 'fx 1234567' })).toEqual({ type: '2', number: 'FX1234567' })
    expect(personId({ pesel: '' })).toBeNull()
  })

  it('RCA: paszport, kod tytułu z emeryturą i niepełnosprawnością, plik zgodny ze schematem', () => {
    const c = workerContributions({ kind: 'civil', base: 3000, sickness: false, accidentRatePct: 1.67, minWage: 4806, fpExempt: true })
    const input: DraEmployerInput = {
      month: '2026-12',
      dueDay: 15,
      payer,
      accidentRatePct: 1.67,
      filledOn: '2027-01-05',
      persons: [
        { lastName: 'Shevchenko', firstName: 'Olena', pesel: 'FX1234567', idType: '2', titleCode: '0411', pensionDigit: '1', disabilityDigit: '2', ...c },
        { lastName: 'Nowak', firstName: 'Jan', pesel: '85021512345', titleCode: '0411', ...workerContributions({ kind: 'civil', base: 2000, sickness: false, accidentRatePct: 1.67, minWage: 4806, healthOnly: true }) },
      ],
    }
    expect(validateEmployerInput(input)).toEqual([])
    const rca = buildRca(input)
    expect(rca).toContain('<A><p1>Shevchenko</p1><p2>Olena</p2><p3>2</p3><p4>FX1234567</p4></A>')
    expect(rca).toContain('<p1><p1>0411</p1><p2>1</p2><p3>2</p3></p1>')
    expect(c.fp).toBe(0)
    expect(c.fgsp).toBe(0)
    const r = xmllint(buildKedu([buildDraEmployer(input, 1), rca]))
    if (r !== null) expect(r).toBe('ok')
  })

  it('ZZA dla zleceniobiorcy z innym tytułem i ZUA z paszportem – zgodne ze schematem', () => {
    const person: RegistrationPerson = {
      pesel: 'FX1234567',
      idType: '2',
      lastName: 'Shevchenko',
      firstName: 'Olena',
      birthDate: '1990-04-02',
      citizenship: 'ukraińskie',
      titleCode: '0411',
      pensionDigit: '0',
      disabilityDigit: '1',
      address: { postalCode: '80001', city: 'Gdańsk', commune: 'Gdańsk', street: 'Długa', house: '1', flat: null },
    }
    expect(validateRegistration({ payer, person })).toEqual([])
    const zza = buildZza({ payer, person, from: '2026-12-01', nfz: '11R', filledOn: '2026-12-03' }, 1)
    expect(zza).toContain('<III><p3>2</p3><p4>FX1234567</p4><p5>Shevchenko</p5>')
    expect(zza).toContain('<V><p1><p1>0411</p1><p2>0</p2><p3>1</p3></p1></V>')
    expect(zza).toContain('<VI><p1>2026-12-01</p1><p2>11R</p2></VI>')
    const zua = buildZua({ payer, person, from: '2026-12-01', nfz: '11R', filledOn: '2026-12-03' }, 2)
    const zwua = buildZwua({ payer, person, lastDay: '2026-12-31', filledOn: '2026-12-03' }, 3)
    const r = xmllint(buildKedu([zza, zua, zwua]))
    if (r !== null) expect(r).toBe('ok')
  })

  it('walidacja: dokument bez daty urodzenia', () => {
    const person: RegistrationPerson = { pesel: 'FX1234567', idType: '2', lastName: 'A', firstName: 'B', titleCode: '0411' }
    expect(validateRegistration({ payer, person }).join(' ')).toContain('data urodzenia')
  })
})
