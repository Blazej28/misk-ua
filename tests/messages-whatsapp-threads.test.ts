import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import {
  canSeeAllWhatsApp,
  groupWhatsAppThreads,
  isWaThreadId,
  phoneFromWaThreadId,
  waThreadId,
  whatsAppThreadMessages,
  type WaRow,
} from '@/lib/messages/whatsapp-threads'

const row = (over: Partial<WaRow>): WaRow => ({
  id: Math.random().toString(36).slice(2),
  direction: 'incoming',
  body: '',
  user_phone: '+48600100200',
  user_name: 'Błażej',
  media_content_type: null,
  media_url: null,
  stored_file_url: null,
  file_name: null,
  num_media: 0,
  created_at: '2026-11-27T15:00:00Z',
  ...over,
})

describe('identyfikator rozmowy WhatsApp', () => {
  it('numer ↔ id', () => {
    expect(waThreadId('+48600100200')).toBe('wa_48600100200')
    expect(isWaThreadId('wa_48600100200')).toBe(true)
    expect(isWaThreadId('wa_abc')).toBe(false)
    expect(phoneFromWaThreadId('wa_48600100200')).toBe('+48600100200')
  })
})

describe('groupWhatsAppThreads', () => {
  const rows = [
    row({ direction: 'outgoing', body: 'Odpowiedź MiSKi', created_at: '2026-11-27T15:02:00Z' }),
    row({ body: 'Pytanie', created_at: '2026-11-27T15:01:00Z' }),
    row({ user_phone: '+48536005421', user_name: 'Maritsa', body: 'Hej', created_at: '2026-11-27T14:00:00Z' }),
  ]
  const mine = new Set(['+48600100200', '48600100200'])

  it('zwykły użytkownik widzi tylko swoją rozmowę', () => {
    const t = groupWhatsAppThreads(rows, mine, false)
    expect(t).toHaveLength(1)
    expect(t[0].subject).toContain('moja rozmowa')
    expect(t[0].last_message).toEqual({ body: 'Odpowiedź MiSKi', sender: 'MiSKa' })
  })

  it('superadmin widzi rozmowy wszystkich', () => {
    const t = groupWhatsAppThreads(rows, mine, true)
    expect(t.map(x => x.subject)).toEqual(['WhatsApp: moja rozmowa z MiSKa', 'WhatsApp: Maritsa z MiSKa'])
  })

  it('role', () => {
    expect(canSeeAllWhatsApp('accountant', false)).toBe(false)
    expect(canSeeAllWhatsApp('company_owner', false)).toBe(false)
    expect(canSeeAllWhatsApp('viewer', false)).toBe(false)
    // Superadmin we własnej firmie (członek) widzi tylko swoje rozmowy, jak każdy
    expect(canSeeAllWhatsApp('company_owner', true, true)).toBe(false)
    expect(canSeeAllWhatsApp(null, true)).toBe(true)
  })
})

describe('whatsAppThreadMessages', () => {
  it('od najstarszej, zdjęcie jako załącznik, MiSKa po drugiej stronie', () => {
    const m = whatsAppThreadMessages(
      [
        row({ direction: 'outgoing', body: 'Mam protokół', created_at: '2026-11-27T15:02:00Z' }),
        row({
          body: 'Protokół',
          media_content_type: 'image/jpeg',
          stored_file_url: '/api/files/x.jpg',
          file_name: 'x.jpg',
          num_media: 1,
        }),
      ],
      true,
    )
    expect(m[0]).toMatchObject({ sender: 'Ty', mine: true, body: 'Protokół' })
    expect(m[0].attachments[0]).toMatchObject({ file_name: 'x.jpg', url: '/api/files/x.jpg' })
    expect(m[1]).toMatchObject({ sender: 'MiSKa', mine: false, attachments: [] })
  })
})
