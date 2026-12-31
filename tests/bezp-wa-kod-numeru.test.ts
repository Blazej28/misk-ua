import { describe, it, expect, beforeEach, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'

// RC-04: przypomnienie kodu podpinania numeru WhatsApp mówi, które konto prosi, i ostrzega,
// żeby nie wysyłać kodu, gdy numeru nie wpisała ta osoba (inaczej obcy podpiąłby cudzy numer do swojego konta).
let db: FakeDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/ai/private', () => ({ generateText: vi.fn() }))

beforeEach(() => {
  db = new FakeDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-08T10:00:00Z'))
  db.rows('users').push({ id: 'u-obcy', name: 'Jan Obcy', email: 'jan@obcy.pl' })
  db.rows('phone_verifications').push({
    user_id: 'u-obcy',
    phone: '+48500100200',
    code: '654321',
    verified_at: null,
    expires_at: '2026-12-09T10:00:00Z',
    created_at: '2026-12-08T09:00:00Z',
  })
})

describe('kod podpinania numeru WhatsApp', () => {
  it('mówi, które konto prosi, i ostrzega przed wysłaniem kodu', async () => {
    const { guestWhatsAppReply } = await import('@/lib/whatsapp/guest')
    const r = await guestWhatsAppReply({ phone: '+48500100200', body: 'dzień dobry', numMedia: 0, messageId: null })
    expect(r.intent).toBe('guest_pending_code')
    expect(r.reply).toContain('Jan Obcy, j***@obcy.pl')
    expect(r.reply).toContain('КОД 654321')
    expect(r.reply).toMatch(/НЕ надсилайте код/)
    expect(r.reply).not.toContain('jan@obcy.pl')
  })
})
