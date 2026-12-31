/**
 * Audyt 360: dane jednej firmy albo osoby nie trafiają do drugiej (SEC-18, SEC-20, SEC-21, SEC-22, SEC-35).
 * Zachowanie w przeglądarce: e2e/zmiana-firmy-formularze.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const h = vi.hoisted(() => ({ transcribe: vi.fn(async () => ({ text: 'zapytaj księgową o ZUS' })) }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/auth/company-access', () => ({
  requireUser: async () => ({ user: { id: 'u1' } }),
  requireCompanyAccess: async () => ({ access: { user: { id: 'u1', name: 'Osoba' }, role: 'company_owner' } }),
  jsonError: (status: number, error: string) => Response.json({ error }, { status }),
}))
vi.mock('@/lib/whatsapp/voice', () => ({ transcribeVoice: h.transcribe }))

import { POST } from '@/app/api/voice/messages/route'
import { continuesHistory } from '@/components/si-msk/use-miska-history'
import { ownedBy } from '@/lib/offline/queue'
import { onSessionReset, resetSessionMemory } from '@/lib/session-reset'
import { createLoadTickets } from '@/lib/use-current-load'

describe('wczytywanie formularza firmy', () => {
  it('spóźniona odpowiedź poprzedniej firmy przepada, a jej ponowne wczytanie nie psuje bieżącej', () => {
    let now = 'A|2026'
    const ticket = createLoadTickets(() => now)
    const a = ticket('A|2026')
    expect(a()).toBe(true)
    now = 'B|2026'
    const b = ticket('B|2026')
    const staleReload = ticket('A|2026') // „Zapisz” kliknięte w A kończy się po zmianie firmy
    expect([a(), staleReload(), b()]).toEqual([false, false, true])
    now = 'A|2026'
    expect(a()).toBe(false)
    const again = ticket('A|2026')
    expect([again(), b()]).toEqual([true, false])
  })
})

describe('historia rozmowy z MiSKą', () => {
  const m = (role: 'user' | 'assistant', content: string) => ({ role, content })
  it('po zmianie firmy przyjmuje tylko dalszy ciąg tamtej rozmowy', () => {
    const a = [m('user', 'ile VAT w A?')]
    expect(continuesHistory(a, [...a, m('assistant', '100 zł')])).toBe(true)
    expect(continuesHistory(a, [m('user', 'pytanie z B'), m('assistant', 'odpowiedź')])).toBe(false)
    expect(continuesHistory(a, a)).toBe(false)
    expect(continuesHistory([], a)).toBe(false)
    expect(continuesHistory(undefined, a)).toBe(false)
  })
})

describe('wylogowanie', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('czyści pamięć modułów i dane konta w przeglądarce', () => {
    const removed: string[] = []
    vi.stubGlobal('window', { localStorage: { removeItem: (k: string) => removed.push(k) } })
    const clean = vi.fn()
    onSessionReset(clean)
    resetSessionMemory()
    expect(clean).toHaveBeenCalledOnce()
    expect(removed).toEqual(['superksiegowa_data', 'misk:offline-company'])
  })
})

describe('kolejka offline', () => {
  it('rzeczy jednej osoby nie widać i nie wysyłają się z konta drugiej', () => {
    expect(ownedBy({ userId: 'u1' }, 'u1')).toBe(true)
    expect(ownedBy({ userId: 'u1' }, 'u2')).toBe(false)
    expect(ownedBy({ userId: 'u1' }, null)).toBe(false)
    expect(ownedBy({}, 'u2')).toBe(true)
  })

  describe('to samo nagranie wysłane dwa razy', () => {
    const send = (key: string) => {
      const fd = new FormData()
      fd.set('companyId', 'F1')
      fd.set('clientKey', key)
      fd.set('file', new File([new Uint8Array(2000)], 'n.webm', { type: 'audio/webm' }))
      return POST(new NextRequest('http://x/api/voice/messages', { method: 'POST', body: fd }))
    }
    beforeEach(() => {
      db = new ChaosDb()
      db.unique('voice_messages', ['id'])
      h.transcribe.mockClear()
      vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    it('po kolei: jeden wiersz i jedna płatna transkrypcja', async () => {
      const a = await (await send('abc-123456')).json()
      const b = await (await send('abc-123456')).json()
      expect(b.id).toBe(a.id)
      expect(db.rows('voice_messages')).toHaveLength(1)
      expect(h.transcribe).toHaveBeenCalledTimes(1)
      await send('inne-999999')
      expect(db.rows('voice_messages')).toHaveLength(2)
    })

    it('równolegle: jeden wiersz, obie karty dostają ten sam wynik', async () => {
      const r = await Promise.all([send('abc-123456'), send('abc-123456')])
      const [a, b] = await Promise.all(r.map(x => x.json()))
      expect(r.map(x => x.status)).toEqual([200, 200])
      expect(a.id).toBe(b.id)
      expect(db.rows('voice_messages')).toHaveLength(1)
    })
  })
})
