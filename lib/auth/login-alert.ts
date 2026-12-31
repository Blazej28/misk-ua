import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { sendPushToUser } from '@/lib/push/send'
import { appUrl } from '@/lib/team-server'
import { LOGIN_ALERT_T } from '@/lib/auth/auth-texts'
import { parseDevice } from '@/lib/auth/login-history'
import { EMAIL_MAX, WINDOW_MS, loginKeyHash } from '@/lib/auth/login-throttle'

/**
 * Alert o próbach logowania na cudze konto: e-mail i powiadomienie push do właściciela konta.
 * - złe hasło: po 3. nieudanej próbie w oknie limitu (15 min) i drugi raz, gdy konto się blokuje (10. próba),
 * - poprawne hasło, ale zły/brak kodu 2FA: od razu (hasło zna ktoś inny), najwyżej raz na okno limitu.
 * Licznik to ta sama tabela co limit logowań (auth_login_failures) – bez nowej migracji.
 * Konta demo i nieistniejące adresy nic nie dostają. Błędy nigdy nie blokują logowania.
 */

export const ALERT_AFTER = 3

/** Czy przy tej liczbie nieudanych prób (po zapisaniu bieżącej) wysłać alert. */
export function shouldAlert(count: number): boolean {
  return count === ALERT_AFTER || count === EMAIL_MAX
}

const totpSent = new Map<string, number>()

/** Pierwszy alert 2FA dla konta w oknie limitu (pamięć instancji wystarcza: kolejne próby i tak blokuje limit). */
export function firstTotpAlert(userId: string, now = Date.now()): boolean {
  const last = totpSent.get(userId)
  if (last && now - last < WINDOW_MS) return false
  totpSent.set(userId, now)
  return true
}

export function formatAlertTime(d: Date): string {
  return d.toLocaleString(LOGIN_ALERT_T.locale, {
    timeZone: LOGIN_ALERT_T.timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function describeDevice(ua: string | null | undefined): string {
  const d = parseDevice(ua)
  const kind = LOGIN_ALERT_T.device[d.kind] ?? d.kind
  return d.browser ? `${kind}, ${d.browser}` : kind
}

async function failureCount(email: string): Promise<number> {
  const { count, error } = await createServiceRoleClient()
    .from('auth_login_failures')
    .select('id', { count: 'exact', head: true })
    .eq('email_hash', loginKeyHash('email', email))
    .gte('created_at', new Date(Date.now() - WINDOW_MS).toISOString())
  return error ? 0 : (count ?? 0)
}

/** Wywołać po zapisaniu nieudanej próby (recordLoginFailure) dla istniejącego, prawdziwego konta. */
export async function maybeAlertFailedLogin(opts: {
  user: { id: string; email: string; is_demo?: unknown }
  kind: 'password' | 'totp'
  ip: string
  userAgent: string | null
}): Promise<void> {
  try {
    if (opts.user.is_demo === true) return
    let count = 0
    if (opts.kind === 'password') {
      count = await failureCount(opts.user.email)
      if (!shouldAlert(count)) return
    } else if (!firstTotpAlert(opts.user.id)) return

    const text = LOGIN_ALERT_T.body({
      kind: opts.kind,
      count,
      when: formatAlertTime(new Date()),
      device: describeDevice(opts.userAgent),
      ip: opts.ip === 'unknown' ? '–' : opts.ip,
      blocked: count >= EMAIL_MAX,
    })
    const url = `${appUrl()}/settings/password`
    await Promise.all([
      emailConfigured()
        ? sendEmail({
            to: [opts.user.email],
            subject: LOGIN_ALERT_T.subject[opts.kind],
            text,
            html: notificationEmailHtml(LOGIN_ALERT_T.subject[opts.kind], text, { label: LOGIN_ALERT_T.button, url }),
          }).then(r => {
            if ('error' in r) console.error('[login-alert] email:', r.error)
          })
        : Promise.resolve(),
      sendPushToUser(opts.user.id, {
        title: LOGIN_ALERT_T.pushTitle[opts.kind],
        body: opts.kind === 'totp' ? LOGIN_ALERT_T.pushBodyTotp : LOGIN_ALERT_T.pushBody(count),
        url: '/settings/password',
        tag: 'login-alert',
        urgent: true,
      }).catch(() => 0),
    ])
  } catch (e) {
    console.error('[login-alert]', (e as Error).message)
  }
}
