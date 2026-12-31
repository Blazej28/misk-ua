/** Kolejka WhatsApp: brak jednego szablonu w Meta (132001) nie zatrzymuje powiadomień z innym szablonem. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MaxRowsDb } from './helpers/max-rows-supabase'

const h = vi.hoisted(() => ({ sent: [] as { to: string; name: string }[] }))
let db: MaxRowsDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/whatsapp/meta', () => ({
  metaConfigured: () => true,
  metaFromNumber: () => 'whatsapp:+48000000000',
  metaSendText: vi.fn(),
  metaSendMedia: vi.fn(),
  metaSendTemplate: async (to: string, name: string) => {
    h.sent.push({ to, name })
    return name === 'miska_wiadomosc_czeka'
      ? { ok: false, error: 'Meta 404: (#132001) Template name does not exist in the translation' }
      : { ok: true, id: `id-${to}` }
  },
}))

beforeEach(() => {
  h.sent = []
  const base = new MaxRowsDb()
  // Zapis historii po wysłaniu: atrapa zna tylko odczyt
  db = Object.assign(Object.create(base), {
    from: (t: string) =>
      Object.assign(base.from(t), {
        insert: (row: Record<string, unknown>) => (base.rows(t).push(row), Promise.resolve({ error: null })),
      }),
  }) as MaxRowsDb
  const add = (n: number, template_key: string) =>
    base.rows('whatsapp_messages').push({
      id: `m${n}`,
      direction: 'outgoing',
      status: 'queued',
      to_number: `whatsapp:+4850000000${n}`,
      user_phone: `+4850000000${n}`,
      raw_payload: { template_key },
      created_at: new Date(Date.now() - (10 - n) * 60_000).toISOString(),
    })
  add(1, 'waiting')
  add(2, 'waiting')
  add(3, 'adminAnswer')
})

describe('retryQueuedTemplates', () => {
  it('pomija tylko brakujący szablon i wysyła pozostałe', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { retryQueuedTemplates } = await import('@/lib/whatsapp/send')
    const r = await retryQueuedTemplates()
    expect(h.sent.map(s => s.name)).toEqual(['miska_wiadomosc_czeka', 'miska_odpowiedz_na_pytanie'])
    expect(r.sent).toBe(1)
    expect(r.errors).toHaveLength(1)
    // W dzienniku widać, którego szablonu brakuje
    expect(String(log.mock.calls[0][0])).toContain('miska_wiadomosc_czeka')
    log.mockRestore()
  })
})
