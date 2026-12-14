import { describe, expect, it } from 'vitest'
import {
  dueA1Reminder,
  dueStartReminder,
  isA1Country,
  monthsBetween,
  postingAlerts,
  postingPhase,
  sanitizePosting,
  type PostingRow,
} from '@/lib/hr/posting/core'
import { COUNTRY_OPTIONS, HOME, HOST_RULES, declarationRequired, hostRule } from '@/lib/hr/posting/posting-texts'

const base: PostingRow = {
  id: 'p1',
  host_country: 'DE',
  kind: 'posting',
  start_date: '2027-01-10',
  end_date: '2027-03-31',
  a1_status: 'todo',
  declaration_status: 'todo',
}
const opts = { declarationRequired: true, a1Applies: true }

describe('delegowanie – ostrzeżenia', () => {
  it('brak A1 i zgłoszenia na 14 dni przed wyjazdem, wcześniej cisza', () => {
    expect(postingAlerts(base, '2026-12-01', opts)).toEqual([])
    expect(postingAlerts(base, '2026-12-28', opts)).toEqual(['a1_missing', 'declaration_missing'])
  })
  it('A1 krótsze niż wyjazd i kończące się w ciągu 30 dni', () => {
    const p = {
      ...base,
      a1_status: 'issued' as const,
      a1_valid_until: '2027-02-28',
      declaration_status: 'submitted' as const,
    }
    expect(postingAlerts(p, '2027-01-05', opts)).toEqual(['a1_short'])
    expect(postingAlerts(p, '2027-02-10', opts)).toEqual(['a1_expiring'])
    expect(postingAlerts(p, '2027-03-02', opts)).toEqual(['a1_expired'])
  })
  it('zakończone delegowanie bez ostrzeżeń, 24 miesiące i cudzoziemiec spoza UE', () => {
    expect(postingAlerts(base, '2027-04-01', opts)).toEqual([])
    const long = {
      ...base,
      end_date: '2029-01-10',
      a1_status: 'not_needed' as const,
      declaration_status: 'submitted' as const,
    }
    expect(postingAlerts(long, '2027-01-01', { ...opts, workerCitizenship: 'UA' })).toEqual([
      'over_24m',
      'third_country_worker',
    ])
    expect(postingAlerts(long, '2027-01-01', { ...opts, workerCitizenship: 'PL' })).toEqual(['over_24m'])
  })
  it('fazy i miesiące', () => {
    expect(postingPhase(base, '2027-01-09')).toBe('planned')
    expect(postingPhase(base, '2027-01-10')).toBe('active')
    expect(postingPhase(base, '2027-04-01')).toBe('ended')
    expect(monthsBetween('2027-01-10', '2029-01-09')).toBe(24)
    expect(monthsBetween('2027-01-10', '2029-01-08')).toBe(23)
  })
})

describe('delegowanie – przypomnienia', () => {
  it('A1: 30/14/7 dni przed końcem, gdy kończy się przed powrotem', () => {
    const p = { ...base, a1_status: 'issued' as const, a1_valid_until: '2027-02-28' }
    expect(dueA1Reminder(p, '2027-01-20')).toBeNull()
    expect(dueA1Reminder(p, '2027-02-01')).toBe('month')
    expect(dueA1Reminder({ ...p, a1_reminder_month_sent_at: 'x' }, '2027-02-15')).toBe('two_weeks')
    expect(dueA1Reminder({ ...p, a1_valid_until: '2027-03-31' }, '2027-03-25')).toBeNull()
  })
  it('przed wyjazdem: raz, 7 dni wcześniej', () => {
    expect(dueStartReminder(base, '2027-01-02', opts)).toBeNull()
    expect(dueStartReminder(base, '2027-01-03', opts)).toEqual({ a1: true, declaration: true })
    expect(dueStartReminder({ ...base, start_reminder_sent_at: 'x' }, '2027-01-05', opts)).toBeNull()
    expect(
      dueStartReminder({ ...base, a1_status: 'issued', declaration_status: 'submitted' }, '2027-01-05', opts),
    ).toBeNull()
  })
})

describe('delegowanie – kraje i formularz', () => {
  it('kraje docelowe z instrukcją i obowiązkiem zgłoszenia', () => {
    for (const c of ['DE', 'AT', 'BE', 'NL', 'FR']) expect(HOST_RULES.some(h => h.code === c)).toBe(true)
    expect(declarationRequired(hostRule('DE'), 'construction')).toBe(true)
    expect(declarationRequired(hostRule('DE'), 'other')).toBe(false)
    expect(declarationRequired(hostRule('BE'), 'other')).toBe(true)
    expect(hostRule('IT').url).toContain('europa.eu')
    expect(COUNTRY_OPTIONS).not.toContain(HOME.country)
    expect(isA1Country('ch')).toBe(true)
    expect(isA1Country('UA')).toBe(false)
  })
  it('sanitizePosting', () => {
    expect(
      sanitizePosting({ person_name: 'Jan', host_country: 'de', start_date: '2027-01-02', end_date: '2027-01-01' }),
    ).toEqual({ error: 'dates' })
    const r = sanitizePosting({
      person_name: ' Jan Kowalski ',
      host_country: 'at',
      start_date: '2027-01-02',
      end_date: '2027-02-01',
      kind: 'zly',
      a1_status: 'issued',
      sector: 'kosmos',
    })
    expect('row' in r && r.row).toMatchObject({
      person_name: 'Jan Kowalski',
      host_country: 'AT',
      kind: 'posting',
      a1_status: 'issued',
      declaration_status: 'todo',
      sector: 'other',
    })
  })
})
