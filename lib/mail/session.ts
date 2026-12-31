import { type MailAccountRow, noteMailAccountUse, updateMailAccount } from './accounts'
import { openGraphSession, refreshMicrosoftToken } from './graph'
import { openImapSession } from './imap'
import type { MailSession } from './provider'
import { sealMailSecret, unsealMailSecret } from './secret'
import { MT } from './texts'
import { MailError } from './types'

/** Połączenie ze skrzynką osoby na czas jednego żądania (Microsoft: odświeżenie tokenu, gdy wygasł). */
export async function openMailSession(a: MailAccountRow): Promise<MailSession> {
  if (a.provider === 'microsoft') {
    let access = unsealMailSecret(a.access_sealed)
    if (!access || !a.token_expires_at || Date.parse(a.token_expires_at) < Date.now() + 60_000) {
      const refresh = unsealMailSecret(a.secret_sealed)
      if (!refresh) throw new MailError(MT.errMicrosoftExpired, 401, 'expired')
      try {
        const t = await refreshMicrosoftToken(refresh)
        access = t.access_token
        await updateMailAccount(a.user_id, a.id, {
          access_sealed: sealMailSecret(t.access_token),
          secret_sealed: t.refresh_token ? sealMailSecret(t.refresh_token) : a.secret_sealed,
          token_expires_at: t.expires_at,
          last_error: null,
        })
      } catch (e) {
        await noteMailAccountUse(a.id, (e as Error).message)
        throw e
      }
    }
    return openGraphSession(access)
  }
  const password = unsealMailSecret(a.secret_sealed)
  if (!password || !a.imap_host || !a.smtp_host) throw new MailError(MT.errAuth, 400, 'auth')
  try {
    return await openImapSession({
      email: a.email,
      username: a.username || a.email,
      password,
      imap: { host: a.imap_host, port: a.imap_port ?? 993, secure: a.imap_secure ?? true },
      smtp: { host: a.smtp_host, port: a.smtp_port ?? 465, secure: a.smtp_secure ?? true },
    })
  } catch (e) {
    await noteMailAccountUse(a.id, (e as Error).message)
    throw e
  }
}

/** Wykonanie operacji na skrzynce i zwolnienie połączenia (IMAP wraca do puli na 45 s); błąd zapisany przy skrzynce. Czas w logach: „[poczta] czas”. */
export async function withMailSession<T>(a: MailAccountRow, fn: (s: MailSession) => Promise<T>, op = 'op'): Promise<T> {
  const t0 = Date.now()
  const s = await openMailSession(a)
  const t1 = Date.now()
  let ok = false
  try {
    const r = await fn(s)
    ok = true
    if (a.last_error) await noteMailAccountUse(a.id, null)
    return r
  } catch (e) {
    if (!(e instanceof MailError) || e.code === 'auth' || e.code === 'connect' || (e.status ?? 500) >= 500)
      s.markBroken?.()
    if (e instanceof MailError && (e.code === 'auth' || e.code === 'expired' || e.code === 'connect'))
      await noteMailAccountUse(a.id, e.message)
    throw e
  } finally {
    await s.close()
    console.info(
      `[poczta] czas ${op} ${a.provider === 'microsoft' ? 'graph' : 'imap'} polaczenie=${t1 - t0}ms${s.reused ? ' (z puli)' : ''} operacja=${Date.now() - t1}ms ${ok ? 'ok' : 'blad'}`,
    )
  }
}
