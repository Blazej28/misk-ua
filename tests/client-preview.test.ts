import { describe, expect, it } from 'vitest'
import { isPreviewWriteBlocked } from '@/lib/view-mode'

describe('podgląd jako klient: zapisy wstrzymane', () => {
  it('odczyty przechodzą', () => {
    expect(isPreviewWriteBlocked('/api/invoices?company_id=1', 'GET')).toBe(false)
    expect(isPreviewWriteBlocked('/api/invoices', undefined)).toBe(false)
    expect(isPreviewWriteBlocked('https://x.supabase.co/rest/v1/invoices', 'GET')).toBe(false)
  })
  it('zapisy do API aplikacji są wstrzymane', () => {
    expect(isPreviewWriteBlocked('/api/invoices', 'POST')).toBe(true)
    expect(isPreviewWriteBlocked('/api/invoices/1', 'delete')).toBe(true)
    expect(isPreviewWriteBlocked('https://app.example.com/api/team/members', 'PATCH')).toBe(true)
  })
  it('logowanie i sesja przechodzą', () => {
    expect(isPreviewWriteBlocked('/api/auth/logout', 'POST')).toBe(false)
    expect(isPreviewWriteBlocked('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', 'POST')).toBe(false)
  })
  it('bezpośrednie zapisy do Supabase są wstrzymane', () => {
    expect(isPreviewWriteBlocked('https://x.supabase.co/storage/v1/object/docs/a.pdf', 'POST')).toBe(true)
    expect(isPreviewWriteBlocked('https://x.supabase.co/rest/v1/invoices', 'PATCH')).toBe(true)
  })
})
