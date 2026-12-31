import { NextRequest, NextResponse } from 'next/server'
import { isDemoRequest } from '@/lib/demo/guard'
import { getMailAccess, listMailAccounts, publicForAccess, upsertMailAccount } from '@/lib/mail/accounts'
import { mailErrorResponse, noStore, requireMailUser } from '@/lib/mail/api'
import { microsoftConfigured } from '@/lib/mail/graph'
import { MAIL_PRESETS } from '@/lib/mail/presets'
import { sealMailSecret } from '@/lib/mail/secret'
import { MT } from '@/lib/mail/texts'
import { MailError } from '@/lib/mail/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/poczta/accounts?scope=private — skrzynki (firmowe: własne + udostępnione; private: z części Prywatne) zalogowanej osoby (bez haseł), gotowe ustawienia serwerów, czy działa logowanie Microsoft. */
export async function GET(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  try {
    return NextResponse.json(
      {
        accounts: await listMailAccounts(
          g.user.id,
          request.nextUrl.searchParams.get('scope') === 'private' ? 'private' : 'company',
          request.nextUrl.searchParams.get('companyId'),
        ),
        presets: MAIL_PRESETS.map(p => ({
          id: p.id,
          name: p.name,
          imap: p.imap,
          smtp: p.smtp,
          hint: p.hint ?? null,
          domains: p.domains ?? [],
        })),
        microsoft: microsoftConfigured(),
      },
      noStore,
    )
  } catch (e) {
    return mailErrorResponse(e)
  }
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const port = (v: unknown, def: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : def
}

/**
 * POST /api/poczta/accounts — podłączenie skrzynki hasłem (IMAP/SMTP):
 * { email, password, is_private?, company_id? (nowa skrzynka widoczna tylko w tej firmie), username?, display_name?, label?, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure }.
 * Najpierw próbne logowanie do IMAP i SMTP; hasło zapisujemy zaszyfrowane.
 */
export async function POST(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  if (await isDemoRequest()) return mailErrorResponse(new MailError(MT.errDemo, 403))
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  try {
    const email = str(b.email).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new MailError(MT.errEmail)
    const password = typeof b.password === 'string' ? b.password.slice(0, 500) : ''
    if (!password) throw new MailError(MT.errPassword)
    const imapHost = str(b.imap_host).toLowerCase()
    const smtpHost = str(b.smtp_host).toLowerCase() || imapHost
    if (!imapHost) throw new MailError(MT.errHost)
    const cfg = {
      email,
      username: str(b.username) || email,
      password,
      imap: { host: imapHost, port: port(b.imap_port, 993), secure: b.imap_secure !== false },
      smtp: { host: smtpHost, port: port(b.smtp_port, 465), secure: b.smtp_secure !== false },
    }
    // Biblioteki IMAP/SMTP (ciężkie) wczytujemy dopiero przy podłączaniu skrzynki, lista skrzynek startuje szybciej
    const { verifyImapConfig } = await import('@/lib/mail/imap')
    await verifyImapConfig(cfg)
    const id = await upsertMailAccount(
      g.user.id,
      {
        provider: 'imap',
        email,
        is_private: b.is_private === true,
        display_name: str(b.display_name) || g.user.name || null,
        label: str(b.label, 80) || null,
        imap_host: cfg.imap.host,
        imap_port: cfg.imap.port,
        imap_secure: cfg.imap.secure,
        smtp_host: cfg.smtp.host,
        smtp_port: cfg.smtp.port,
        smtp_secure: cfg.smtp.secure,
        username: cfg.username,
        secret_sealed: sealMailSecret(password),
        access_sealed: null,
        token_expires_at: null,
      },
      typeof b.company_id === 'string' ? b.company_id : null,
    )
    const account = await publicForAccess(g.user.id, await getMailAccess(g.user.id, id))
    return NextResponse.json({ ok: true, account }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}
