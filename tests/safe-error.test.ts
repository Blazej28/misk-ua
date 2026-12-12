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
