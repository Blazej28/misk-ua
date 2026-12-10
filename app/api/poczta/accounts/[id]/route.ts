import { NextRequest, NextResponse } from 'next/server'
import { deleteMailAccount, updateMailAccount } from '@/lib/mail/accounts'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { verifyImapConfig } from '@/lib/mail/imap'
import { sealMailSecret } from '@/lib/mail/secret'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** PATCH /api/poczta/accounts/[id] — { display_name?, label?, signature?, password? } (nowe hasło jest najpierw sprawdzane). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  if (typeof b.display_name === 'string') patch.display_name = b.display_name.trim().slice(0, 200) || null
  if (typeof b.label === 'string') patch.label = b.label.trim().slice(0, 80) || null
  if (typeof b.signature === 'string') patch.signature = b.signature.slice(0, 5000) || null
  try {
    const a = g.account
    if (typeof b.password === 'string' && b.password && a.provider === 'imap' && a.imap_host && a.smtp_host) {
      await verifyImapConfig({
        email: a.email,
        username: a.username || a.email,
        password: b.password,
        imap: { host: a.imap_host, port: a.imap_port ?? 993, secure: a.imap_secure ?? true },
        smtp: { host: a.smtp_host, port: a.smtp_port ?? 465, secure: a.smtp_secure ?? true },
      })
      patch.secret_sealed = sealMailSecret(b.password)
      patch.last_error = null
    }
    return NextResponse.json({ ok: true, account: await updateMailAccount(g.user.id, id, patch) }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}

/** DELETE /api/poczta/accounts/[id] — odłączenie skrzynki (poczta na serwerze zostaje, usuwamy połączenie i hasło). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  try {
    await deleteMailAccount(g.user.id, id)
    return NextResponse.json({ ok: true }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}
