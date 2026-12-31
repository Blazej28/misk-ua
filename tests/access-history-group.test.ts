import { describe, expect, it } from 'vitest'
import { groupAccessHistory, type AccessEntry } from '@/lib/access-history-group'

let n = 0
const e = (action: string, at: string, extra: Partial<AccessEntry> = {}): AccessEntry => ({
  id: `e${++n}`,
  at,
  action,
  who: null,
  whom: null,
  email: null,
  role: 'accountant',
  roleBefore: null,
  permissions: null,
  permissionsBefore: null,
  source: null,
  cascade: false,
  ...extra,
})
const NOW = new Date('2026-12-10T08:00:00Z')

describe('Historia dostępów: zaproszenie + przyjęcie = jeden wpis', () => {
  it('łączy po invitation_id, sortuje po dacie przyjęcia', () => {
    const rows = groupAccessHistory(
      [
        e('granted', '2026-12-07T13:19:00Z', { invitationId: 'i1', email: 'BIURO@x.pl', whom: 'Agnieszka' }),
        e('invited', '2026-12-07T11:45:00Z', {
          invitationId: 'i1',
          email: 'biuro@x.pl',
          who: 'Błażej',
          inviteStatus: 'accepted',
        }),
        e('invited', '2026-11-24T12:51:00Z', { invitationId: 'i2', email: 'm@x.pl', inviteStatus: 'accepted' }),
        e('granted', '2026-11-27T17:05:00Z', { invitationId: 'i2', email: 'm@x.pl' }),
        e('changed', '2026-11-28T10:00:00Z', { email: 'm@x.pl' }),
      ],
      NOW,
    )
    expect(rows.map(r => r.kind)).toEqual(['invite', 'single', 'invite'])
    const first = rows[0]
    expect(first.kind === 'invite' && first.state).toBe('accepted')
    expect(first.kind === 'invite' && first.invite.who).toBe('Błażej')
    expect(first.at).toBe('2026-12-07T13:19:00Z')
  })

  it('bez invitation_id paruje po e-mailu; bez przyjęcia = oczekuje albo wygasło', () => {
    const rows = groupAccessHistory(
      [
        e('invited', '2026-12-01T10:00:00Z', { email: 'a@x.pl' }),
        e('granted', '2026-12-02T10:00:00Z', { email: 'A@x.pl', invitationId: 'z' }),
        e('invited', '2026-12-09T10:00:00Z', {
          invitationId: 'p',
          email: 'p@x.pl',
          inviteStatus: 'pending',
          inviteExpiresAt: '2026-12-16T10:00:00Z',
        }),
        e('invited', '2026-11-01T10:00:00Z', {
          invitationId: 'q',
          email: 'q@x.pl',
          inviteStatus: 'pending',
          inviteExpiresAt: '2026-11-08T10:00:00Z',
        }),
      ],
      NOW,
    )
    const st = rows.map(r => (r.kind === 'invite' ? `${r.invite.email}:${r.state}` : r.kind))
    expect(st).toEqual(['p@x.pl:pending', 'a@x.pl:accepted', 'q@x.pl:expired'])
  })

  it('anulowane zaproszenie to też jeden wpis; przyjęcie bez zaproszenia zostaje osobno', () => {
    const rows = groupAccessHistory(
      [
        e('invited', '2026-12-01T10:00:00Z', { invitationId: 'r', email: 'r@x.pl', inviteStatus: 'revoked' }),
        e('invite_revoked', '2026-12-03T10:00:00Z', { invitationId: 'r', email: 'r@x.pl', who: 'Właściciel' }),
        e('granted', '2026-12-04T10:00:00Z', { email: 'self@x.pl', source: 'self_accountant' }),
      ],
      NOW,
    )
    expect(rows).toHaveLength(2)
    expect(rows[0].kind).toBe('single')
    expect(rows[1].kind === 'invite' && rows[1].state).toBe('revoked')
    expect(rows[1].kind === 'invite' && rows[1].outcome?.who).toBe('Właściciel')
  })
})
