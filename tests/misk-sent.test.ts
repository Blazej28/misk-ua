import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
import { mergeSent, type MiskSentItem } from '@/lib/mail/misk-sent'

const it_ = (id: string, at: string): MiskSentItem => ({
  id,
  kind: 'new',
  at,
  to: [],
  subject: '',
  text: '',
  logId: null,
})

describe('mergeSent', () => {
  it('łączy odpowiedzi i nowe wiadomości od najnowszych i przycina', () => {
    const a = [it_('n1', '2026-12-17T03:00:00Z'), it_('n2', '2026-12-15T10:00:00Z')]
    const b = [it_('r1', '2026-12-16T09:00:00Z')]
    expect(mergeSent(a, b, 10).map(x => x.id)).toEqual(['n1', 'r1', 'n2'])
    expect(mergeSent(a, b, 2).map(x => x.id)).toEqual(['n1', 'r1'])
  })
})
