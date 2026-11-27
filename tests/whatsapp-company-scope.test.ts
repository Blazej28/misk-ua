import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { companyScope, isFollowUpQuestion, wantsAllCompanies } from '@/lib/whatsapp/incoming'

const A = { id: 'a', name: 'Alfa' }
const B = { id: 'b', name: 'Beta' }
const two = { companies: [A, B] }

describe('wantsAllCompanies', () => {
  it('rozpoznaje prośbę o wszystkie firmy', () => {
    expect(wantsAllCompanies('podaj wszystkie')).toBe(true)
    expect(wantsAllCompanies('ZUS wszystkie firmy')).toBe(true)
    expect(wantsAllCompanies('dla wszystkich moich firm')).toBe(true)
  })
  it('„wszystkie podatki” to nie wszystkie firmy', () => {
    expect(wantsAllCompanies('wszystkie podatki')).toBe(false)
    expect(wantsAllCompanies('ZUS')).toBe(false)
  })
})

describe('companyScope', () => {
  it('firma z wiadomości ma pierwszeństwo', () => {
    expect(companyScope('ZUS Beta', two, B, A)).toEqual({ company: B, defaulted: false, all: false })
  })
  it('bez nazwy firmy: ostatnio używana, z dopiskiem', () => {
    expect(companyScope('ZUS', two, null, A)).toEqual({ company: A, defaulted: true, all: false })
  })
  it('„wszystkie” przy kilku firmach: wszystkie firmy', () => {
    expect(companyScope('ZUS podaj wszystkie', two, null, A)).toEqual({ company: null, defaulted: false, all: true })
  })
  it('jedna firma: bez dopisku', () => {
    expect(companyScope('ZUS', { companies: [A] }, null, A)).toEqual({ company: A, defaulted: false, all: false })
  })
})

import { isShortCompanyAnswer } from '@/lib/whatsapp/incoming'

describe('isShortCompanyAnswer', () => {
  it('numer albo sama nazwa firmy to wybór firmy', () => {
    expect(isShortCompanyAnswer('2')).toBe(true)
    expect(isShortCompanyAnswer('Dopieszczanie Wnętrz Błażej')).toBe(true)
  })
  it('pytanie z nazwą firmy nie jest wyborem firmy', () => {
    expect(isShortCompanyAnswer('Podaj ile fachowcy mają przychodu za październik')).toBe(false)
    expect(isShortCompanyAnswer('Fachowcy ZUS?')).toBe(false)
  })
})

describe('isFollowUpQuestion', () => {
  it('rozpoznaje pytania nawiązujące', () => {
    expect(isFollowUpQuestion('Czy protokół został zapisany w historii')).toBe(true)
    expect(isFollowUpQuestion('a za wrzesień?')).toBe(true)
    expect(isFollowUpQuestion('I w Fachowcach?')).toBe(true)
    expect(isFollowUpQuestion('gdzie trafił ten paragon')).toBe(true)
  })
  it('nie łapie zwykłych pytań', () => {
    expect(isFollowUpQuestion('Ile mam do zapłaty VAT?')).toBe(false)
    expect(isFollowUpQuestion('Czy został mi ZUS do zapłaty')).toBe(false)
    expect(isFollowUpQuestion('Jakie mam przychody za październik')).toBe(false)
  })
})
