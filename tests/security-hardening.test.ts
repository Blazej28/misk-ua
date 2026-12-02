import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { demoBlockedApi } from '@/lib/demo/api-block'

describe('konto demo nie przyjmuje zaproszeń do prawdziwych firm', () => {
  it('blokuje przyjęcie zaproszenia i zaproszenia protokolanta', () => {
    expect(demoBlockedApi('POST', '/api/join')).toBe(true)
    expect(demoBlockedApi('POST', '/api/join/abc')).toBe(true)
    expect(demoBlockedApi('POST', '/api/protokolant/invitations/1')).toBe(true)
    expect(demoBlockedApi('POST', '/api/protokolant/zaproszenie/abc')).toBe(true)
  })
  it('odczyt i zwykła praca w firmie demo działają', () => {
    expect(demoBlockedApi('GET', '/api/join')).toBe(false)
    expect(demoBlockedApi('POST', '/api/invoicing/invoices')).toBe(false)
  })
})

describe('moduły tylko serwerowe', () => {
  it('lib/supabase-data.ts nie jest akcją serwera (bez logowania byłaby dostępna dla każdego)', () => {
    const src = readFileSync('lib/supabase-data.ts', 'utf8')
    expect(src).not.toMatch(/^\s*['"]use server['"]/m)
  })
  it('logowanie: hasło demo tylko dla kont demo', () => {
    const src = readFileSync('app/api/auth/login/route.ts', 'utf8')
    expect(src).toMatch(/isDemoMode\(\) && dbUser\.is_demo === true && password === DEMO_PASSWORD/)
  })
})
