import { NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'
import { getMailAccess, type MailAccess, type MailAccountRow } from './accounts'
import { MT } from './texts'
import { MailError } from './types'
import { safeErrorText } from '@/lib/security/safe-error'

type Guard<T> = ({ error?: undefined } & T) | { error: NextResponse }

/** Zalogowana osoba (bez podglądu „jako użytkownik” – cudzej poczty nie pokazujemy nawet superadminowi). */
export async function requireMailUser(): Promise<Guard<{ user: SessionUser }>> {
  const g = await requireUser()
  if (g.error) return g
  if (g.user.previewBy) return { error: jsonError(403, MT.errPreview) }
  return { user: g.user }
}

/**
 * Skrzynka dostępna dla osoby: własna albo udostępniona (access.role = 'owner' | 'member').
 * write: true – wysyłanie, usuwanie i oznaczanie; osoba z samym podglądem dostaje 403.
 */
export async function requireMailAccount(
  accountId: string,
  opts: { write?: boolean } = {},
): Promise<Guard<{ user: SessionUser; account: MailAccountRow; access: MailAccess }>> {
  const g = await requireMailUser()
  if (g.error) return g
  try {
    const access = await getMailAccess(g.user.id, accountId)
    if (opts.write && access.readOnly) return { error: jsonError(403, MT.errReadOnly) }
    return { user: g.user, account: access.account, access }
  } catch (e) {
    return { error: mailErrorResponse(e) }
  }
}

export function mailErrorResponse(e: unknown): NextResponse {
  if (e instanceof MailError)
    return NextResponse.json(
      { success: false, error: safeErrorText(e.message), code: e.code ?? null },
      { status: e.status, headers: { 'Cache-Control': 'no-store' } },
    )
  console.error('[poczta]', e)
  return jsonError(500, MT.errGeneric)
}

export const noStore = { headers: { 'Cache-Control': 'no-store' } }
