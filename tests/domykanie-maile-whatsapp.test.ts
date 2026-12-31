/**
 * Audyt architektury 20.12.2026 A-08: przerwana obsługa maila albo WhatsAppa jest wznawiana z crona,
 * najwyżej 3 razy, a świeża (trwająca) obsługa nie jest ruszana. Atrapa bazy (bez sieci).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
const wa = vi.hoisted(() => ({
  guest: vi.fn(async () => ({ reply: 'odpowiedź', background: null, intent: 'guest' })),
  send: vi.fn(async (_to: string, _text: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> => ({
    ok: true,
    id: 'OUT1',
  })),
}))
vi.mock('@/lib/whatsapp/guest', async orig => ({ ...((await orig()) as object), guestWhatsAppReply: wa.guest }))
vi.mock('@/lib/client-comm/inbound', () => ({
  routeMetaToCompany: async () => false,
  applyProviderStatus: async () => undefined,
}))
vi.mock('@/lib/whatsapp/meta', async orig => ({
  ...((await orig()) as object),
  metaMarkRead: async () => true,
  metaSendText: wa.send,
}))

import { resumeStuckWhatsApp } from '@/lib/whatsapp/meta-process'
import { resumeStuckInboundEmails } from '@/lib/email/inbound'

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

beforeEach(() => {
  db = new ChaosDb()
  wa.guest.mockClear()
  wa.send.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('WhatsApp – wznawianie przerwanej obsługi', () => {
  it('po 3 próbach wiadomość dostaje „failed”, świeża obsługa zostaje nietknięta', async () => {
    db.rows('whatsapp_webhook_claims').push(
      {
        message_id: 'M1',
        status: 'processing',
        attempts: 3,
        payload: { id: 'M1' },
        created_at: ago(60),
        updated_at: ago(30),
      },
      {
        message_id: 'M2',
        status: 'processing',
        attempts: 1,
        payload: { id: 'M2' },
        created_at: ago(1),
        updated_at: ago(1),
      },
    )
    const r = await resumeStuckWhatsApp(Date.now() + 5_000)
    expect(r).toMatchObject({ resumed: 0, gaveUp: 1 })
    expect(db.rows('whatsapp_webhook_claims')[0]).toMatchObject({ status: 'failed', payload: null })
    expect(db.rows('whatsapp_webhook_claims')[1]).toMatchObject({ status: 'processing', attempts: 1 })
  })

  it('przerwana obsługa → przejęta warunkowo (licznik prób) i obsłużona ponownie', async () => {
    // Wiadomość bez nadawcy: obsługa kończy się od razu, ale zajęcie przechodzi w „done”
    db.rows('whatsapp_webhook_claims').push({
      message_id: 'M3',
      status: 'processing',
      attempts: 1,
      payload: { id: 'M3', from: '', media: [] },
      created_at: ago(20),
      updated_at: ago(20),
    })
    const r = await resumeStuckWhatsApp(Date.now() + 5_000)
    expect(r.resumed).toBe(1)
    expect(db.rows('whatsapp_webhook_claims')[0]).toMatchObject({ status: 'done', attempts: 2, payload: null })
  })
})

describe('WhatsApp – obsługa przerwana po zapisie wiadomości (PERF-02, audyt 29.12.2026)', () => {
  const claim = () => ({
    message_id: 'M4',
    status: 'processing',
    attempts: 1,
    payload: {
      id: 'M4',
      from: '48500100200',
      text: 'wystaw fakturę dla Testowej, 100 zł',
      type: 'text',
      media: [],
      phoneNumberId: 'P',
      displayNumber: '48111',
      contactName: 'Testowa Osoba',
      timestamp: null,
    },
    created_at: ago(20),
    updated_at: ago(20),
  })
  const savedRow = (processed: boolean) => ({ id: 'w1', message_sid: 'M4', direction: 'incoming', processed })

  it('wiadomość jest już w historii: praca nie jest powtarzana, osoba dostaje jedną informację', async () => {
    db.rows('whatsapp_webhook_claims').push(claim())
    db.rows('whatsapp_messages').push(savedRow(false))
    await resumeStuckWhatsApp(Date.now() + 5_000)
    expect(wa.guest).not.toHaveBeenCalled()
    expect(wa.send).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(wa.send.mock.calls[0])).toContain('Вибачте')
    expect(db.rows('whatsapp_messages').find(r => r.id === 'w1')).toMatchObject({ processed: true })
    expect(db.rows('whatsapp_webhook_claims')[0]).toMatchObject({ status: 'done' })
  })

  it('wiadomość oznaczona jako obsłużona: bez drugiej wiadomości', async () => {
    db.rows('whatsapp_webhook_claims').push(claim())
    db.rows('whatsapp_messages').push(savedRow(true))
    await resumeStuckWhatsApp(Date.now() + 5_000)
    expect(wa.send).not.toHaveBeenCalled()
  })

  it('informacja się nie wysłała: zajęcie zostaje do kolejnej próby', async () => {
    db.rows('whatsapp_webhook_claims').push(claim())
    db.rows('whatsapp_messages').push(savedRow(false))
    wa.send.mockResolvedValueOnce({ ok: false, error: 'awaria' })
    await resumeStuckWhatsApp(Date.now() + 5_000)
    expect(db.rows('whatsapp_webhook_claims')[0]).toMatchObject({ status: 'processing', attempts: 2 })
    expect(db.rows('whatsapp_messages')[0]).toMatchObject({ processed: false })
  })

  it('wiadomości nie ma w historii: zwykła obsługa od początku', async () => {
    db.rows('whatsapp_webhook_claims').push(claim())
    await resumeStuckWhatsApp(Date.now() + 5_000)
    expect(wa.guest).toHaveBeenCalledTimes(1)
    expect(wa.send).toHaveBeenCalled()
  })
})

describe('poczta – wznawianie przerwanego odczytu', () => {
  it('po 3 wznowieniach mail dostaje „błąd” z podpowiedzią, świeży zostaje „w trakcie”', async () => {
    db.rows('email_inbound_log').push(
      { id: 'E1', company_id: 'F', status: 'processing', resume_count: 3, created_at: ago(60) },
      { id: 'E2', company_id: 'F', status: 'processing', resume_count: 0, created_at: ago(2) },
    )
    const r = await resumeStuckInboundEmails(Date.now() + 5_000)
    expect(r).toMatchObject({ gaveUp: 1 })
    expect(db.rows('email_inbound_log')[0].status).toBe('error')
    expect(String(db.rows('email_inbound_log')[0].note)).toMatch(/ще раз/)
    expect(db.rows('email_inbound_log')[1]).toMatchObject({ status: 'processing', resume_count: 0 })
  })
})
