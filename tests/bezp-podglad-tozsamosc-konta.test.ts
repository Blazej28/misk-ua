import { describe, it, expect, beforeAll } from 'vitest'
import { previewBlocksPrivate } from '@/lib/security/preview-private'
import { encodePreview } from '@/lib/auth/preview-as'

/**
 * AUDYT A (17.12.2026), A-02 – „Widok jako” superadmina a zmiany na KONCIE oglądanej osoby.
 * getSessionUser() w podglądzie zwraca oglądaną osobę, a proxy blokuje tylko dane prywatne (konto prywatne, PIT, push,
 * zgoda na politykę). Trasy /api/me/* (numer WhatsApp, prośby o numer, zaproszenia) i zgłoszenie się jako właściciel
 * z linku (/api/join-klient) działają „jako ta osoba”. Superadmin może np. przypiąć SWÓJ numer WhatsApp do jej konta
 * (kod KOD wysyła ze swojego telefonu) i dalej, po 2 h podglądu i bez wpisów „Widoku jako”, rozmawiać z MiSKą
 * jako ta osoba. Oczekiwanie: podgląd blokuje zmiany tożsamości konta. Test był czerwony na 3c9b43f2, poprawka w lib/security/preview-private.ts.
 */
const SA = { uid: 'sa-1', role: 'super_admin' }
let cookie = ''
beforeAll(() => {
  process.env.SESSION_SECRET = 'audyt-a-test-secret-0123456789abcdef'
  cookie = encodePreview({ companyId: 'C', userId: 'user-x', by: SA.uid })
})

describe('AUDYT A-02: podgląd „jako” nie zmienia tożsamości konta oglądanej osoby', () => {
  it('kontrola: konto prywatne jest już blokowane', () => {
    expect(previewBlocksPrivate('GET', '/api/konto-prywatne', SA, cookie)).toBe(true)
  })
  it.each([
    ['PUT', '/api/me/phone'],
    ['POST', '/api/me/phone-claims/abc'],
    ['POST', '/api/me/invitations/abc'],
    ['POST', '/api/join-klient/abcdefghijklmnopqrstuvwxyz'],
  ])('%s %s w podglądzie powinno być zablokowane', (method, path) => {
    expect(previewBlocksPrivate(method, path, SA, cookie)).toBe(true)
  })
})
