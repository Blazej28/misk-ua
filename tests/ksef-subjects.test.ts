import { describe, expect, it } from 'vitest'
import { isOtherRole, normalizeSubjects } from '@/lib/ksef/subjects'

describe('typy faktur KSeF', () => {
  it('ustawienie z kreatora: pusta lista i brak = wszystkie, nieznane pomijane, kolejność stała', () => {
    expect(normalizeSubjects(null)).toBeNull()
    expect(normalizeSubjects([])).toBeNull()
    expect(normalizeSubjects(['x'])).toBeNull()
    expect(normalizeSubjects(['SubjectAuthorized', 'Subject2', 'x'])).toEqual(['Subject2', 'SubjectAuthorized'])
  })
  it('podmiot inny i upoważniony to role poza sprzedażą i zakupami', () => {
    expect(isOtherRole('Subject3')).toBe(true)
    expect(isOtherRole('SubjectAuthorized')).toBe(true)
    expect(isOtherRole('Subject2')).toBe(false)
    expect(isOtherRole(null)).toBe(false)
  })
})
