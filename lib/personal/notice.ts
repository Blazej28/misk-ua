/** Okienko „Rozlicz własne podatki” pokazujemy raz każdemu użytkownikowi. */
export const PERSONAL_INTRO_NOTICE = 'personal_tax_intro_v1'

/** Nowego klienta nie zasypujemy informacjami: okienko o koncie prywatnym pokazujemy po tygodniu od założenia konta. W demo od razu. */
export const INTRO_DELAY_DAYS = 7
export function introDue(me: { created_at?: string | null; is_demo?: boolean | null } | null, now = Date.now()): boolean {
  if (!me) return true
  if (me.is_demo) return true
  const created = me.created_at ? new Date(me.created_at).getTime() : NaN
  if (!Number.isFinite(created)) return true
  return now - created >= INTRO_DELAY_DAYS * 86_400_000
}
