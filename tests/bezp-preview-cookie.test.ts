import { describe, expect, it } from 'vitest'
import { encodePreview, parsePreview } from '@/lib/auth/preview-as'

// „Widok jako” działa tylko z ciasteczkiem wydanym przez /api/nimda/podglad (wpis w dzienniku)
const secret = 'test-secret-preview-1234'
const now = Date.parse('2026-12-16T10:00:00Z')

describe('podpisane ciasteczko „Widok jako”', () => {
  it('ręcznie ustawiona wartość „firma:osoba” nie działa', () => {
    expect(parsePreview('0:ksiegowa', { by: 'root', now, secret })).toBeNull()
    expect(parsePreview('11111111-2222-3333-4444-555555555555:abc-1', { now, secret })).toBeNull()
  })
  it('wydane ciasteczko działa tylko dla superadmina, który je dostał', () => {
    const c = encodePreview({ companyId: 'c1', userId: 'u1', by: 'root' }, now, secret)
    expect(parsePreview(c, { by: 'root', now, secret })).toEqual({ companyId: 'c1', userId: 'u1' })
    expect(parsePreview(c, { by: 'root2', now, secret })).toBeNull()
  })
  it('zmieniona osoba, inny sekret albo po 2 godzinach – nieważne', () => {
    const c = encodePreview({ companyId: 'c1', userId: 'u1', by: 'root' }, now, secret)
    expect(parsePreview(c.replace(':u1:', ':u2:'), { by: 'root', now, secret })).toBeNull()
    expect(parsePreview(c, { by: 'root', now, secret: 'inny-sekret-1234567' })).toBeNull()
    expect(parsePreview(c, { by: 'root', now: now + 2 * 3600_000 + 1000, secret })).toBeNull()
  })
})
