/**
 * Mail na adres firmy → filtr spamu: oszustwo trafia do „Spamu” bez powiadomienia i bez pobierania plików,
 * a decyzje ludzi („To spam” / „To nie spam”) są ważniejsze od filtra. Atrapa bazy i Resend (bez sieci).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { handleReceivedEmail, markEmailHandled, recentInboxLog, spamInboxLog } from '@/lib/email/inbound'

const PHISH = 'Meta\nYour page will be suspended. You have 24 hours to submit an appeal.'
const send = (id: string, body = PHISH, attachments: { id: string; filename: string; content_type: string }[] = []) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ text: body, headers: {}, attachments })),
  )
  return handleReceivedEmail({
    type: 'email.received',
    data: {
      email_id: id,
      from: 'Support <x@obca.edu>',
      to: ['firma@dokumenty.mojasuperksiegowa.pl'],
      subject: 'Final Warning from Facebook',
      attachments,
    },
  })
}
const log = (id: string) => db.rows('email_inbound_log').find(r => String(r.provider_id).startsWith(id))!

beforeEach(() => {
  db = new ChaosDb()
  db.rows('companies').push({ id: 'F1', name: 'Firma', invoice_inbox_token: 'firma', deleted_at: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllGlobals())

describe('filtr spamu w odbiorze maili', () => {
  it('oszustwo → „Spam”, bez powiadomienia, pliki niepobrane', async () => {
    await send('M1', PHISH, [{ id: 'a', filename: 'appeal.pdf', content_type: 'application/pdf' }])
    expect(log('M1')).toMatchObject({ handled_action: 'spam', handled_by: 'auto', status: 'spam', saved: 0 })
    expect(String(log('M1').note)).toContain('Meta / Facebook')
    expect(db.rows('client_notifications')).toHaveLength(0)
    expect(await spamInboxLog('F1')).toHaveLength(1)
    expect(await recentInboxLog('F1')).toHaveLength(0)
  })

  it('„To nie spam” przywraca mail, a kolejne od tego nadawcy omijają filtr', async () => {
    await send('M1')
    await markEmailHandled('F1', String(log('M1').id), 'not_spam', 'U1')
    expect(log('M1').handled_at).toBeNull()
    expect(await recentInboxLog('F1')).toHaveLength(1)
    await send('M2')
    expect(log('M2').handled_action ?? null).toBeNull()
    expect(db.rows('client_notifications')).toHaveLength(1)
  })

  it('„To spam” przy zwykłym mailu: następne od tego nadawcy też do spamu', async () => {
    await send('M1', 'Dzień dobry, oferta na meble.')
    expect(log('M1').handled_action ?? null).toBeNull()
    await markEmailHandled('F1', String(log('M1').id), 'spam', 'U1')
    await send('M2', 'Dzień dobry, kolejna oferta.')
    expect(log('M2')).toMatchObject({ handled_action: 'spam', handled_by: 'auto' })
  })
})
