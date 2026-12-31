import { createServiceRoleClient } from '@/lib/supabase/server'
import { linkedDemoEmail } from '@/lib/demo/linked-email'
import { sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { ACCOUNT_CHANGE_LABELS, type AccountChange, type SupportReadKind } from '@/lib/support-access'
import { rowsIn } from '@/lib/supabase/fetch-all'

/**
 * Obowiązkowy ślad działań superadmina w cudzych firmach i kontach (regulamin § 10a, RODO art. 5 ust. 2;
 * 02). Wpisy trafiają do company_admin_events (action 'superadmin_access'), więc firma widzi je
 * w „Dostępach firmy” (GET /api/team/support-access) niezależnie od tego, czy przeglądarka wysłała okno z powodem.
 */

const HOUR = 3600_000
/** Ostatni zapis wejścia superadmina w firmę w tej instancji serwera (ogranicza zapytania do bazy). */
const recent = new Map<string, number>()

/**
 * Testowe panele tego superadmina (firma demo jego przypiętego konta demo): to nie jest cudza firma.
 * Trafia tu np. zapytanie strony wysłane w chwili „Wróć do swojego konta”. Dema innych osób zostają w dzienniku.
 */
async function isOwnTestCompany(userId: string, companyId: string): Promise<boolean> {
  const sb = createServiceRoleClient()
  const { data: demo } = await sb.from('users').select('id').eq('email', linkedDemoEmail(userId)).maybeSingle()
  if (!demo) return false
  const { data } = await sb
    .from('company_users')
    .select('id')
    .eq('company_id', companyId)
    .eq('user_id', (demo as { id: string }).id)
    .limit(1)
  return !!data?.length
}

/**
 * Wejście superadmina w firmę, w której nie jest członkiem: wpis 'superadmin_access' (source 'server',
 * powód 'unspecified') najwyżej raz na godzinę na firmę. Błąd zapisu nie blokuje żądania, ale trafia do logów.
 */
export async function noteSuperAdminCompanyAccess(
  user: { id: string; name?: string | null },
  companyId: string,
  memberRows: Promise<unknown[]> | unknown[],
): Promise<void> {
  try {
    const rows = await memberRows
    if (rows.length) return // własna firma superadmina – nie jest „wejściem w cudzą firmę”
    const key = `${user.id}:${companyId}`
    const now = Date.now()
    if ((recent.get(key) ?? 0) > now - HOUR) return
    const sb = createServiceRoleClient()
    const since = new Date(now - HOUR).toISOString()
    const { data: prev } = await sb
      .from('company_admin_events')
      .select('id')
      .eq('company_id', companyId)
      .eq('actor_id', user.id)
      .eq('action', 'superadmin_access')
      // sam odczyt listy albo pliku (niżej) to nie wejście w firmę
      .neq('details->>source', 'read')
      .gte('created_at', since)
      .limit(1)
    if (!(prev ?? []).length) {
      const { data: company } = await sb
        .from('companies')
        .select('id, name, nip, is_demo')
        .eq('id', companyId)
        .maybeSingle()
      if (!company) return
      const c = company as { name?: string | null; nip?: string | null; is_demo?: boolean }
      if (c.is_demo && (await isOwnTestCompany(user.id, companyId))) return
      const { error } = await sb.from('company_admin_events').insert({
        company_id: companyId,
        company_name: c.name ?? null,
        company_nip: c.nip ?? null,
        action: 'superadmin_access',
        actor_id: user.id,
        actor_name: user.name ?? null,
        details: { source: 'server', reason: 'unspecified' },
      })
      if (error) {
        console.error('[superadmin-audit] wpis wejścia:', error.message)
        return
      }
    }
    recent.set(key, now)
    if (recent.size > 5000) recent.clear()
  } catch (e) {
    console.error('[superadmin-audit] wpis wejścia:', (e as Error).message)
  }
}

/** Jak często ten sam rodzaj odczytu tej samej firmy trafia do dziennika (listę odświeża się wiele razy dziennie). */
const READ_WINDOW: Record<SupportReadKind, number> = { miska: 24 * HOUR, whatsapp: 24 * HOUR, file: HOUR }

/**
 * Odczyt danych cudzych firm poza ekranami firmy (audyt P7-03, P5-04): lista rozmów z MiSKą, rozmowy WhatsApp, plik
 * z linku. Wpis w „Dostępach firmy” każdej firmy, której dane były na liście. Własne firmy superadmina i dema – bez wpisu.
 * Błąd zapisu nie blokuje odczytu, ale trafia do logów.
 */
export async function noteSuperAdminReads(
  user: { id: string; name?: string | null; role?: string | null },
  companyIds: (string | null | undefined)[],
  what: SupportReadKind,
): Promise<void> {
  if (user.role !== 'super_admin') return
  try {
    const now = Date.now()
    const keyOf = (c: string) => `${what}:${user.id}:${c}`
    const fresh = [...new Set(companyIds.filter((c): c is string => !!c))].filter(
      c => (recent.get(keyOf(c)) ?? 0) <= now - READ_WINDOW[what],
    )
    if (!fresh.length) return
    const sb = createServiceRoleClient()
    const since = new Date(now - READ_WINDOW[what]).toISOString()
    const [companies, own, logged] = await Promise.all([
      rowsIn(fresh, part => sb.from('companies').select('id, name, nip, is_demo').in('id', part)),
      rowsIn(fresh, part =>
        sb.from('company_users').select('company_id').eq('user_id', user.id).in('company_id', part),
      ),
      rowsIn(fresh, part =>
        sb
          .from('company_admin_events')
          .select('company_id')
          .eq('action', 'superadmin_access')
          .eq('actor_id', user.id)
          .eq('details->>source', 'read')
          .eq('details->>what', what)
          .gte('created_at', since)
          .in('company_id', part),
      ),
    ])
    if (companies.error || own.error || logged.error)
      throw new Error((companies.error ?? own.error ?? logged.error)!.message)
    const skip = new Set([...(own.data ?? []), ...(logged.data ?? [])].map(r => String(r.company_id)))
    const rows = (
      (companies.data ?? []) as { id: string; name?: string | null; nip?: string | null; is_demo?: boolean }[]
    )
      .filter(c => !c.is_demo && !skip.has(c.id))
      .map(c => ({
        company_id: c.id,
        company_name: c.name ?? null,
        company_nip: c.nip ?? null,
        action: 'superadmin_access',
        actor_id: user.id,
        actor_name: user.name ?? null,
        details: { source: 'read', what },
      }))
    if (rows.length) {
      const { error } = await sb.from('company_admin_events').insert(rows)
      if (error) throw new Error(error.message)
    }
    if (recent.size > 5000) recent.clear()
    for (const c of fresh) recent.set(keyOf(c), now)
  } catch (e) {
    console.error('[superadmin-audit] wpis odczytu:', (e as Error).message)
  }
}

/** Potwierdzone wejście (okno z powodem) ważne tyle godzin; potem okno pyta ponownie. */
export const SUPERADMIN_CONFIRM_HOURS = 12
const confirmedCache = new Map<string, number>()

/**
 * Czy superadmin potwierdził wejście do cudzej firmy (okno „Wejście do firmy jako obsługa MiSK” z powodem innym
 * niż „bez podania”) w ostatnich SUPERADMIN_CONFIRM_HOURS godzinach. Bez tego zmiany w cudzej firmie są blokowane;
 * własne firmy superadmina (wiersz w company_users) nie wymagają potwierdzenia.
 */
export async function superAdminEntryConfirmed(
  userId: string,
  companyId: string,
  memberRows: Promise<unknown[]> | unknown[],
): Promise<boolean> {
  const key = `${userId}:${companyId}`
  const now = Date.now()
  if ((confirmedCache.get(key) ?? 0) > now - 5 * 60_000) return true
  if ((await memberRows).length) return true
  const { data, error } = await createServiceRoleClient()
    .from('company_admin_events')
    .select('id')
    .eq('company_id', companyId)
    .eq('actor_id', userId)
    .eq('action', 'superadmin_access')
    .eq('details->>source', 'company_switcher')
    .neq('details->>reason', 'unspecified')
    .gte('created_at', new Date(now - SUPERADMIN_CONFIRM_HOURS * HOUR).toISOString())
    .limit(1)
  if (error) {
    console.error('[superadmin-audit] potwierdzenie wejścia:', error.message)
    return false
  }
  if (!(data ?? []).length) return false
  confirmedCache.set(key, now)
  if (confirmedCache.size > 5000) confirmedCache.clear()
  return true
}

export const SUPERADMIN_CONFIRM_TEXT =
  'Najpierw potwierdź wejście do tej firmy: wybierz powód w oknie „Wejście do firmy jako obsługa MiSK”. Wpis trafi do dziennika firmy.'

/**
 * Zmiana cudzego konta przez superadmina (e-mail, telefon, wyłączenie 2FA): wpis w „Dostępach firmy” każdej firmy
 * tej osoby i e-mail do niej na dotychczasowy adres (przy zmianie e-maila – na stary, żeby przejęcie konta
 * nie przeszło po cichu).
 */
export async function noteSuperAdminAccountChange(params: {
  actor: { id: string; name?: string | null }
  target: { id: string; name?: string | null; email?: string | null }
  changes: AccountChange[]
}): Promise<{ logged: number; notified: boolean }> {
  const { actor, target, changes } = params
  if (!changes.length) return { logged: 0, notified: false }
  const sb = createServiceRoleClient()
  let logged = 0
  try {
    const { data: links } = await sb.from('company_users').select('company_id').eq('user_id', target.id).limit(500)
    const companyIds = [...new Set(((links ?? []) as { company_id: string }[]).map(l => l.company_id))]
    if (companyIds.length) {
      const { data: companies } = await sb.from('companies').select('id, name, nip').in('id', companyIds)
      const rows = ((companies ?? []) as { id: string; name?: string | null; nip?: string | null }[]).map(c => ({
        company_id: c.id,
        company_name: c.name ?? null,
        company_nip: c.nip ?? null,
        action: 'superadmin_access',
        actor_id: actor.id,
        actor_name: actor.name ?? null,
        details: {
          source: 'account_change',
          changes,
          target_user_id: target.id,
          target_name: target.name ?? target.email ?? null,
        },
      }))
      if (rows.length) {
        const { error } = await sb.from('company_admin_events').insert(rows)
        if (error) console.error('[superadmin-audit] wpis zmiany konta:', error.message)
        else logged = rows.length
      }
    }
  } catch (e) {
    console.error('[superadmin-audit] wpis zmiany konta:', (e as Error).message)
  }

  let notified = false
  const to = String(target.email ?? '').trim()
  if (to.includes('@')) {
    const what = changes.map(c => ACCOUNT_CHANGE_LABELS[c]).join(', ')
    const text =
      `Dzień dobry,\n\nadministrator MiSK zmienił dane Twojego konta: ${what}.\n` +
      `Jeśli nie prosiłeś(-aś) o tę zmianę, od razu odpowiedz na tę wiadomość albo napisz do obsługi MiSK.\n\n` +
      `Zespół MiSK`
    const r = await sendEmail({
      to: [to],
      subject: 'Zmiana danych Twojego konta w MiSK',
      text,
      html: notificationEmailHtml('Zmiana danych Twojego konta w MiSK', text),
    }).catch(e => ({ error: (e as Error).message }))
    if ('error' in r) console.error('[superadmin-audit] powiadomienie o zmianie konta:', r.error)
    else notified = true
  }
  return { logged, notified }
}
