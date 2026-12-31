/**
 * Historia dostępów: zaproszenie i jego przyjęcie (albo anulowanie) jako JEDEN wpis na osobę.
 * W bazie (company_access_events) zostają osobne zdarzenia – łączymy je tylko do wyświetlenia.
 * Parowanie: po details.invitation_id, a gdy go brak (np. zaproszenie z prośby o dostęp) –
 * po e-mailu: najbliższe wcześniejsze, jeszcze otwarte zaproszenie tej samej osoby.
 */
export interface AccessEntry {
  id: string
  at: string
  action: string
  who: string | null
  whom: string | null
  email: string | null
  role: string | null
  roleBefore: string | null
  permissions: string[] | null
  permissionsBefore: string[] | null
  source: string | null
  cascade: boolean
  invitationId?: string | null
  /** Stan zaproszenia w company_invitations (pending/accepted/revoked/…) – tylko przy 'invited'. */
  inviteStatus?: string | null
  inviteExpiresAt?: string | null
  /** „Eksport danych”: co pobrano i ile pozycji. */
  scope?: string | null
  count?: number | null
  /** Zmiany dostępu do skrzynek e-mail (Poczta). */
  mailboxes?: { email: string; from: string; to: string }[] | null
}

export type InviteState = 'accepted' | 'pending' | 'expired' | 'revoked'

export interface InviteGroup {
  kind: 'invite'
  id: string
  /** Data do sortowania: ostatnie zdarzenie w grupie. */
  at: string
  state: InviteState
  invite: AccessEntry
  /** Przyjęcie (granted) albo anulowanie (invite_revoked). */
  outcome: AccessEntry | null
}

export interface SingleRow {
  kind: 'single'
  id: string
  at: string
  entry: AccessEntry
}

export type AccessRow = InviteGroup | SingleRow

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

export function groupAccessHistory(entries: AccessEntry[], now: Date = new Date()): AccessRow[] {
  const asc = [...entries].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  const groups: InviteGroup[] = []
  const singles: SingleRow[] = []
  const byInvitation = new Map<string, InviteGroup>()

  for (const e of asc) {
    if (e.action === 'invited') {
      const g: InviteGroup = { kind: 'invite', id: e.id, at: e.at, state: 'pending', invite: e, outcome: null }
      groups.push(g)
      if (e.invitationId) byInvitation.set(e.invitationId, g)
      continue
    }
    if (e.action === 'granted' || e.action === 'invite_revoked') {
      let g = e.invitationId ? byInvitation.get(e.invitationId) : undefined
      if (g && g.outcome) g = undefined
      if (!g && e.email) {
        const mail = norm(e.email)
        for (let i = groups.length - 1; i >= 0; i--) {
          const c = groups[i]
          if (!c.outcome && norm(c.invite.email) === mail) {
            // Przy parowaniu po e-mailu nie łączymy z zaproszeniem, które ma inny invitation_id niż zdarzenie
            if (e.invitationId && c.invite.invitationId && c.invite.invitationId !== e.invitationId) continue
            g = c
            break
          }
        }
      }
      if (g) {
        g.outcome = e
        g.at = e.at
        g.state = e.action === 'granted' ? 'accepted' : 'revoked'
        continue
      }
    }
    singles.push({ kind: 'single', id: e.id, at: e.at, entry: e })
  }

  for (const g of groups) {
    if (g.outcome) continue
    const st = g.invite.inviteStatus
    if (st === 'revoked') g.state = 'revoked'
    else if (st === 'expired') g.state = 'expired'
    else if (st === 'accepted') g.state = 'accepted'
    else if (g.invite.inviteExpiresAt && new Date(g.invite.inviteExpiresAt).getTime() < now.getTime())
      g.state = 'expired'
    else g.state = 'pending'
  }

  return [...groups, ...singles].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
}
