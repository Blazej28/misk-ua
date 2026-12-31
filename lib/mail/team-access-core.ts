/** Dostęp osoby do skrzynki w Dostępach firmy (typy i czyste funkcje, także dla przeglądarki). */
export type MailLevel = 'none' | 'view' | 'full'

export interface MailboxGrant {
  id: string
  level: MailLevel
}

export interface TeamMailbox {
  id: string
  email: string
  label: string | null
  owner_id: string
  /** null = skrzynka zalogowanej osoby. */
  owner_name: string | null
  /** Tylko właściciel skrzynki zmienia, kto ją widzi. */
  mine: boolean
  /** Nazwa innej firmy, której osobom skrzynka jest już udostępniona ('' = nazwa nieznana, null = wolna). */
  elsewhere: string | null
  members: { user_id: string; level: 'view' | 'full' }[]
}

export const exactIds = (ids: string[]) => Array.from(new Set(ids))

export const mailLevel = (r: { read_only?: boolean | null }): 'view' | 'full' => (r.read_only ? 'view' : 'full')

export const levelOf = (b: TeamMailbox, userId: string): MailLevel =>
  b.owner_id === userId ? 'full' : (b.members.find(m => m.user_id === userId)?.level ?? 'none')

/** Kolejny poziom po kliknięciu w zestawieniu: brak → podgląd → pełny → brak. */
export const nextMailLevel = (l: MailLevel): MailLevel => (l === 'none' ? 'view' : l === 'view' ? 'full' : 'none')

/** Lista skrzynek z żądania: tylko poprawne wpisy, każda skrzynka raz. */
export function parseMailGrants(v: unknown): MailboxGrant[] {
  const out = new Map<string, MailLevel>()
  for (const x of Array.isArray(v) ? v.slice(0, 50) : []) {
    const g = x as { id?: unknown; level?: unknown } | null
    if (typeof g?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(g.id)) continue
    if (g.level === 'none' || g.level === 'view' || g.level === 'full') out.set(g.id, g.level)
  }
  return [...out].map(([id, level]) => ({ id, level }))
}
