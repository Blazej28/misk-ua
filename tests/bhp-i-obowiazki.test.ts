import { IS_UA } from '@/lib/country'
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DUTIES } from '@/lib/business-duties/content'
import {
  buildChecklist,
  cleanProfile,
  defaultProfile,
  INDUSTRY_TRAITS,
  isDate,
  pkdCodeList,
  progress,
  STAFF,
  TRAITS,
  type DutyProfile,
} from '@/lib/business-duties/core'
import { detectIndustry, INDUSTRIES, isIndustry, type IndustryKey } from '@/lib/onboarding/rules'

const TODAY = '2026-12-23'
const industries = Object.keys(INDUSTRIES) as IndustryKey[]
const ids = (p: DutyProfile) => buildChecklist(DUTIES, p, {}, TODAY).map(r => r.duty.id)
const profile = (industry: IndustryKey, staff = 0, traits: DutyProfile['traits'] = []): DutyProfile => ({
  industry,
  staff,
  traits,
})

describe('treść listy', () => {
  it('klucze są różne, a każdy punkt ma przepis z adresem urzędowym', () => {
    expect(new Set(DUTIES.map(d => d.id)).size).toBe(DUTIES.length)
    for (const d of DUTIES) {
      expect(d.legal.length, d.id).toBeGreaterThan(0)
      for (const l of d.legal)
        expect(l.url, d.id).toMatch(/^https:\/\/(eli\.gov\.pl\/eli\/DU\/|eur-lex\.europa\.eu\/legal-content\/PL\/)/)
    }
  })

  it('progi zatrudnienia odpowiadają przedziałom z ekranu, a ekrany z linków istnieją', () => {
    const mins: number[] = STAFF.map(s => s.min)
    for (const d of DUTIES) {
      for (const n of [d.staffFrom, d.staffTo]) if (n !== undefined) expect(mins, d.id).toContain(n)
      if (d.link) expect(fs.existsSync(`app/(dashboard)${d.link.href}/page.tsx`), d.link.href).toBe(true)
    }
  })

  it('każda cecha firmy coś zmienia na liście', () => {
    const used = new Set(DUTIES.flatMap(d => d.when ?? []))
    for (const t of Object.keys(TRAITS)) expect(used.has(t as never), t).toBe(true)
  })

  it('każda branża ma własne punkty na start i nie powtarza cech', () => {
    for (const i of industries) {
      const { on, more } = INDUSTRY_TRAITS[i]
      expect(new Set([...on, ...more]).size, i).toBe(on.length + more.length)
      expect(ids({ ...defaultProfile(i), staff: 1 }).length, i).toBeGreaterThan(20)
    }
  })

  it.skipIf(IS_UA)('każdy napis ma tłumaczenie w słowniku', () => {
    const known = new Set(
      fs
        .readdirSync('lib/i18n/source')
        .flatMap(f => fs.readFileSync(`lib/i18n/source/${f}`, 'utf8').split('\n'))
        .map(l => l.split('\t')[0]),
    )
    const texts = [
      ...DUTIES.flatMap(d => [d.title, d.text]),
      ...Object.values(TRAITS),
      ...STAFF.map(s => s.label),
      ...Object.values(INDUSTRIES),
    ]
    expect(texts.filter(t => !known.has(t))).toEqual([])
  })
})

describe('dobór do firmy', () => {
  it('rusztowania, paliwa i alkohol pokazują się tylko temu, kto je zaznaczył', () => {
    expect(ids(profile('budownictwo', 1, ['rusztowania']))).toEqual(
      expect.arrayContaining(['rusztowanie-odbior', 'rusztowanie-pogoda', 'praca-na-wysokosci', 'ibwr']),
    )
    expect(ids(profile('transport', 0, ['paliwa']))).toEqual(expect.arrayContaining(['sent', 'adr-kierowcy']))
    const office = ids(profile('it', 1, ['biuro']))
    for (const id of ['rusztowanie-odbior', 'sent', 'alkohol-zezwolenie', 'ibwr']) expect(office).not.toContain(id)
  })

  it('progi: szkolenia od pierwszego pracownika, regulaminy od 10 i 50, własna służba BHP ponad 100', () => {
    expect(ids(profile('uslugi', 0))).not.toContain('szkolenie-wstepne')
    expect(ids(profile('uslugi', 1))).toContain('szkolenie-wstepne')
    expect(ids(profile('uslugi', 1))).not.toContain('regulamin-antymobbing')
    expect(ids(profile('uslugi', 10))).toContain('regulamin-antymobbing')
    expect(ids(profile('uslugi', 50))).toEqual(expect.arrayContaining(['regulamin-pracy', 'zfss', 'sluzba-bhp']))
    expect(ids(profile('uslugi', 101))).toContain('sluzba-bhp-wlasna')
    expect(ids(profile('uslugi', 101))).not.toContain('sluzba-bhp')
  })
})

describe('odhaczanie', () => {
  const p = profile('handel', 1, ['lokal'])
  const bucket = (id: string, marks: Parameters<typeof buildChecklist>[2], today = TODAY) =>
    buildChecklist(DUTIES, p, marks, today).find(r => r.duty.id === id)?.bucket

  it('mam, nie dotyczy i powrót po terminie', () => {
    expect(bucket('gasnice', {})).toBe('todo')
    expect(bucket('gasnice', { gasnice: { status: 'have', valid_until: null } })).toBe('have')
    expect(bucket('gasnice', { gasnice: { status: 'na', valid_until: null } })).toBe('na')
    const dated = { gasnice: { status: 'have' as const, valid_until: '2026-12-23' } }
    expect(bucket('gasnice', dated)).toBe('have')
    expect(bucket('gasnice', dated, '2026-12-24')).toBe('todo')
    expect(bucket('wypadek', {})).toBe('watch')
  })

  it('postęp liczy tylko punkty do odhaczenia, bez „Nie dotyczy” i zasad', () => {
    const base = progress(buildChecklist(DUTIES, p, {}, TODAY))
    expect(base.have).toBe(0)
    const after = progress(
      buildChecklist(
        DUTIES,
        p,
        { gasnice: { status: 'have', valid_until: null }, rodo: { status: 'na', valid_until: null } },
        TODAY,
      ),
    )
    expect(after).toMatchObject({ have: 1, total: base.total - 1 })
  })
})

describe('dane z żądania', () => {
  it('odrzuca nieznaną branżę i liczbę, pomija nieznane cechy', () => {
    expect(cleanProfile({ industry: 'x', staff: 0, traits: [] }, isIndustry)).toBeNull()
    expect(cleanProfile({ industry: 'it', staff: 3, traits: [] }, isIndustry)).toBeNull()
    expect(cleanProfile(null, isIndustry)).toBeNull()
    expect(cleanProfile({ industry: 'it', staff: 1, traits: ['biuro', 'biuro', 'toString'] }, isIndustry)).toEqual({
      industry: 'it',
      staff: 1,
      traits: ['biuro'],
    })
    expect([isDate('2027-02-28'), isDate('2027-02-30'), isDate('27-01-01'), isDate(5)]).toEqual([
      true,
      false,
      false,
      false,
    ])
  })
})

describe('branża z kodów PKD firmy', () => {
  it('czyta kody zapisane jako obiekty z rejestru i jako sam tekst', () => {
    expect(pkdCodeList([{ code: '43.21.Z', name: 'Instalacje elektryczne' }, '56.10.A', null])).toEqual([
      '43.21.Z',
      '56.10.A',
    ])
    expect(pkdCodeList(null)).toEqual([])
    expect(detectIndustry('', null, pkdCodeList([{ code: '43.21.Z' }]))).toBe('budownictwo')
  })
})
