import { describe, it, expect } from 'vitest'
import { isSessionExpiryCandidate, isPublicPage, loginUrlFor } from '@/lib/auth/session-expiry'

const O = 'https://app.example.pl'

describe('wygasła sesja → logowanie', () => {
  it('401 z naszego API to kandydat', () => {
    expect(isSessionExpiryCandidate('/api/companies/1/invoicing-mode', 401, O)).toBe(true)
    expect(isSessionExpiryCandidate(`${O}/api/ksef/inbox`, 401, O)).toBe(true)
  })
  it('pomija inne statusy, obce domeny i trasy logowania', () => {
    expect(isSessionExpiryCandidate('/api/ksef/inbox', 403, O)).toBe(false)
    expect(isSessionExpiryCandidate('https://inna.pl/api/x', 401, O)).toBe(false)
    expect(isSessionExpiryCandidate('/api/auth/login', 401, O)).toBe(false)
    expect(isSessionExpiryCandidate('/api/auth/change-password', 401, O)).toBe(false)
    expect(isSessionExpiryCandidate('/api/public/invoices/abc', 401, O)).toBe(false)
    expect(isSessionExpiryCandidate('/strona', 401, O)).toBe(false)
  })
  it('adres logowania wraca na tę samą stronę z parametrami', () => {
    expect(loginUrlFor('/invoices', '?company=5', true)).toBe('/login?next=%2Finvoices%3Fcompany%3D5&expired=1')
    expect(loginUrlFor('/', '', true)).toBe('/login?expired=1')
    expect(loginUrlFor('/login', '')).toBe('/login')
  })
  it('strony publiczne nie przekierowują', () => {
    expect(isPublicPage('/login')).toBe(true)
    expect(isPublicPage('/f/abc')).toBe(true)
    expect(isPublicPage('/invoices')).toBe(false)
  })
})
