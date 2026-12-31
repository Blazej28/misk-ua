import { describe, expect, it, vi } from 'vitest'
import { safeErrorText } from '@/lib/security/safe-error'

describe('safeErrorText', () => {
  it('ukrywa wewnętrzne komunikaty bazy', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const raw of [
      'duplicate key value violates unique constraint "invoices_pkey"',
      'insert or update on table "x" violates foreign key constraint "x_company_id_fkey"',
      'null value in column "nip" of relation "companies" violates not-null constraint',
      'column companies.secret_col does not exist',
      'Could not find the table public.foo in the schema cache',
      'invalid input syntax for type uuid: "abc"',
      'permission denied for table users',
    ]) {
      const out = safeErrorText(raw)
      expect(out).not.toMatch(/constraint|relation|column|table|uuid|schema|_pkey|_fkey/i)
      expect(out.length).toBeGreaterThan(5)
    }
  })
  it('przepuszcza komunikaty programu', () => {
    expect(safeErrorText('Brak dostępu do tej firmy')).toBe('Brak dostępu do tej firmy')
    expect(safeErrorText(new Error('Faktura jest już zatwierdzona'))).toBe('Faktura jest już zatwierdzona')
    expect(safeErrorText(undefined)).toBe('')
  })
})

describe('safeErrorStatus (R2-INF-01: zły wpis to 4xx, nie 500)', () => {
  it('mapuje błędy bazy na kody HTTP', async () => {
    const { safeErrorStatus } = await import('@/lib/security/safe-error')
    expect(safeErrorStatus('JSON object requested, multiple (or no) rows returned')).toBe(404)
    // Nowszy PostgREST: wpis usunięty w międzyczasie przez inną osobę
    expect(safeErrorStatus('Cannot coerce the result to a single JSON object')).toBe(404)
    expect(safeErrorStatus('The result contains 0 rows')).toBe(404)
    expect(safeErrorStatus('invalid input syntax for type uuid: "1"')).toBe(400)
    expect(safeErrorStatus('duplicate key value violates unique constraint "x_pkey"')).toBe(409)
    expect(safeErrorStatus('permission denied for table users')).toBe(403)
    expect(safeErrorStatus('canceling statement due to statement timeout')).toBe(503)
    expect(safeErrorStatus('Vercel Blob: No blob credentials found.')).toBe(503)
    expect(safeErrorStatus('Faktura jest już zatwierdzona')).toBe(500)
    expect(safeErrorStatus('Faktura jest już zatwierdzona', 400)).toBe(400)
  })
  it('nie zdradza szczegółów magazynu plików', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(safeErrorText('Vercel Blob: No blob credentials found. Pass a `token` option')).not.toMatch(/Blob|token/)
  })
})
