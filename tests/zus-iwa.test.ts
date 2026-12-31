import { describe, expect, it } from 'vitest'
import { KEDU_XSD, xsdErrors } from './helpers/xsd'
import { buildIwaFile, iwaAverage, iwaDeadline, iwaPkd, iwaRequired, validateIwa, type IwaInput } from '@/lib/zus/iwa'

const input: IwaInput = {
  year: 2026,
  payer: { nip: '5260250995', regon: '012345678', shortName: 'Firma Testowa sp. z o.o.' },
  averageInsured: 12,
  pkd: '62.01.Z',
  injured: 1,
  seriousInjured: 0,
  hazardous: 0,
  filledOn: '2027-01-15',
}

describe('ZUS IWA', () => {
  it('przeciętna: suma miesięcy / 12, 0,5 w górę', () => {
    expect(iwaAverage(Array(12).fill(10))).toBe(10)
    expect(iwaAverage([...Array(10).fill(10), 9, 9])).toBe(10) // 118/12 = 9,83
    expect(iwaAverage([...Array(6).fill(10), ...Array(6).fill(9)])).toBe(10) // 9,5
    expect(iwaAverage([...Array(6).fill(9), ...Array(5).fill(10), 8])).toBe(9) // 112/12 = 9,33
  })
  it('obowiązek: każdy miesiąc z ubezpieczonym i średnio 10', () => {
    expect(iwaRequired(Array(12).fill(10)).required).toBe(true)
    expect(iwaRequired(Array(12).fill(9)).required).toBe(false)
    expect(iwaRequired([0, ...Array(11).fill(20)]).required).toBe(false)
  })
  it('termin: 31 stycznia, w weekend poniedziałek', () => {
    expect(iwaDeadline(2026)).toBe('2027-02-01') // niedziela
    expect(iwaDeadline(2025)).toBe('2026-02-02') // sobota
    expect(iwaDeadline(2023)).toBe('2024-01-31')
  })
  it('PKD bez kropek i walidacja', () => {
    expect(iwaPkd('62.01.Z')).toBe('6201Z')
    expect(iwaPkd('abc')).toBeNull()
    expect(validateIwa(input)).toEqual([])
    expect(validateIwa({ ...input, pkd: '' }).length).toBe(1)
    expect(validateIwa({ ...input, seriousInjured: 2 }).length).toBe(1)
  })
  it('plik zgodny ze schematem KEDU 5.7', () => {
    const xml = buildIwaFile(input)
    expect(xml).toContain('<IV><p1>6201Z</p1><p2>1</p2><p3>0</p3><p4>0</p4></IV>')
    const res = xsdErrors(xml, KEDU_XSD)
    expect(res).toBeNull()
    const jdg = buildIwaFile({
      ...input,
      payer: { ...input.payer, pesel: '85010112345', lastName: 'Kowalski', firstName: 'Jan', birthDate: '1985-01-01' },
    })
    const r2 = xsdErrors(jdg, KEDU_XSD)
    expect(r2).toBeNull()
  })
})
