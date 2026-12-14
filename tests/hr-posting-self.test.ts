import { describe, expect, it } from 'vitest'
import {
  countryCode,
  matchPeople,
  phoneTail,
  postingFiles,
  proposalPatch,
  relevantPostings,
  safeFileName,
  samePerson,
  sanitizeProposal,
  workerView,
} from '@/lib/hr/posting/self-core'
import { answerForWorker } from '@/lib/hr/posting/self'
import {
  COUNTRY_NAMES,
  DECLARATION_CAPTION,
  POSTING_QUESTION,
  POSTING_SCAN_CAPTION,
} from '@/lib/hr/posting/posting-texts'
import { normalizeText } from '@/lib/whatsapp/router'
import type { PostingRow } from '@/lib/hr/posting/core'

const base: PostingRow = {
  id: 'p1',
  host_country: 'DE',
  kind: 'posting',
  start_date: '2027-01-10',
  end_date: '2027-03-31',
  a1_status: 'todo',
  declaration_status: 'todo',
}

describe('delegowanie etap 2 – osoby i kraje', () => {
  const people = [
    { id: '1', name: 'Jan Kowalski' },
    { id: '2', name: 'Janina Nowak' },
    { id: '3', name: 'Marek Kowalski' },
  ]
  it('імена кирилицею', () => {
    const ua = [
      { id: 'a', name: 'Іван Петренко' },
      { id: 'b', name: 'Олег Петренко' },
    ]
    expect(matchPeople('направ Івана Петренка', ua).map(p => p.id)).toEqual(['a'])
    expect(matchPeople('А1 Олег Петренко', ua).map(p => p.id)).toEqual(['b'])
  })
  it('odmiana imienia i nazwiska', () => {
    expect(matchPeople('deleguj Jana Kowalskiego', people).map(p => p.id)).toEqual(['1'])
    expect(matchPeople('Kowalski', people).map(p => p.id)).toEqual(['1', '3'])
    expect(matchPeople('A1 Marka Kowalskiego', people).map(p => p.id)).toEqual(['3'])
    expect(matchPeople('xyz', people)).toEqual([])
  })
  it('kraj z nazwy, odmiany albo kodu', () => {
    expect(countryCode('DE', COUNTRY_NAMES)).toBe('DE')
    expect(countryCode('Німеччини', COUNTRY_NAMES)).toBe('DE')
    expect(countryCode('австрії', COUNTRY_NAMES)).toBe('AT')
    expect(countryCode('Бельгія', COUNTRY_NAMES)).toBe('BE')
    expect(countryCode('??', COUNTRY_NAMES)).toBeNull()
  })
  it('ta sama osoba w dokumencie', () => {
    expect(samePerson('KOWALSKI Jan', 'Jan Kowalski')).toBe(true)
    expect(samePerson('Nowak Anna', 'Jan Kowalski')).toBe(false)
    expect(samePerson(null, 'Jan Kowalski')).toBe(true)
  })
  it('telefon i nazwa pliku', () => {
    expect(phoneTail('+48 600 123 456')).toBe('600123456')
    expect(phoneTail('600-123-456')).toBe('600123456')
    expect(safeFileName('Zaświadczenie A1 (Jan).PDF', 'application/pdf')).toBe('Zaswiadczenie-A1-Jan.pdf')
  })
})

describe('delegowanie etap 2 – odczyt i pliki', () => {
  it('propozycja z odczytu: daty, kraj, pusta = null', () => {
    const p = sanitizeProposal(
      {
        doc: 'a1',
        number: 'PL 123',
        valid_from: '2027-03-31',
        valid_until: '2027-01-10',
        country: 'de',
        confidence: 2,
      },
      'x',
      'now',
    )
    expect(p).toMatchObject({
      doc: 'a1',
      valid_from: '2027-01-10',
      valid_until: '2027-03-31',
      country: 'DE',
      confidence: 1,
    })
    expect(sanitizeProposal({ doc: 'a1' }, null, 'now')).toBeNull()
    expect(sanitizeProposal('zle', null, 'now')).toBeNull()
  })
  it('„Wpisz dane”: A1 i zgłoszenie', () => {
    const a1 = sanitizeProposal({ doc: 'a1', number: 'A1/1', valid_until: '2027-03-31' }, null, 'now')!
    expect(proposalPatch(a1, '2027-01-01')).toEqual({
      a1_number: 'A1/1',
      a1_valid_until: '2027-03-31',
      a1_status: 'issued',
    })
    const dec = sanitizeProposal({ doc: 'declaration', number: '4711' }, null, 'now')!
    expect(proposalPatch(dec, '2027-01-01')).toEqual({
      declaration_ref: '4711',
      declaration_status: 'submitted',
      declaration_submitted_at: '2027-01-01',
    })
  })
  it('lista plików odporna na złe wpisy', () => {
    expect(postingFiles([{ path: 'a', kind: 'zly' }, null, 5])).toMatchObject([{ path: 'a', kind: 'other' }])
    expect(postingFiles(null)).toEqual([])
  })
})

describe('delegowanie etap 2 – pracownik pyta o swoje A1', () => {
  it('widok pracownika', () => {
    expect(workerView(base, '2027-01-01', true, true)).toMatchObject({
      phase: 'planned',
      daysToStart: 9,
      a1: 'missing',
      declaration: 'missing',
    })
    const ok = {
      ...base,
      a1_status: 'issued' as const,
      a1_valid_until: '2027-02-28',
      declaration_status: 'submitted' as const,
    }
    expect(workerView(ok, '2027-01-15', true, true)).toMatchObject({
      phase: 'active',
      a1: 'short',
      declaration: 'submitted',
    })
    expect(workerView(ok, '2027-03-01', true, true).a1).toBe('expired')
  })
  it('które delegowania pokazać', () => {
    const old = { ...base, id: 'o', start_date: '2026-10-01', end_date: '2026-12-01' }
    expect(relevantPostings([old, base], '2027-01-01').map(p => p.id)).toEqual(['p1'])
    expect(relevantPostings([old], '2026-12-20').map(p => p.id)).toEqual(['o'])
    expect(relevantPostings([old], '2027-02-20')).toEqual([])
  })
  it('odpowiedź dla pracownika', () => {
    const row = {
      ...base,
      company_id: 'c',
      person_name: 'Jan Kowalski',
      sector: 'construction',
      a1_status: 'issued' as const,
      a1_number: 'PL123',
      a1_valid_until: '2027-03-31',
      declaration_ref: null,
      contact_name: 'Hans',
      contact_phone: '+49 1',
      files: [],
    }
    const t = answerForWorker([row], 'Firma', '2027-01-05')
    expect(t).toContain('PL123')
    expect(t).toContain('31.03.2027')
    expect(t).toContain('Meldeportal')
    expect(answerForWorker([], 'Firma')).toContain('Firma')
  })
  it('słowa pytań i podpisów plików', () => {
    expect(POSTING_QUESTION.test(normalizeText('Де моя довідка А1?'))).toBe(true)
    expect(POSTING_QUESTION.test(normalizeText('Коли виїзд на роботу?'))).toBe(true)
    expect(POSTING_QUESTION.test(normalizeText('Скільки в мене відпустки'))).toBe(false)
    expect(POSTING_QUESTION.test(normalizeText('довідка про доходи'))).toBe(false)
    expect(POSTING_SCAN_CAPTION.test(normalizeText('A1 Іван Петренко'))).toBe(true)
    expect(POSTING_SCAN_CAPTION.test(normalizeText('Довідка ПФУ Іван'))).toBe(true)
    expect(DECLARATION_CAPTION.test(normalizeText('Підтвердження повідомлення Meldeportal Іван'))).toBe(true)
    expect(DECLARATION_CAPTION.test(normalizeText('A1 Jan Kowalski'))).toBe(false)
  })
})
