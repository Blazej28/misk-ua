import { NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'
import { getOwnMailAccount, type MailAccountRow } from './accounts'
import { MT } from './texts'
import { MailError } from './types'

type Guard<T> = ({ error?: undefined } & T) | { error: NextResponse }

/** Zalogowana osoba (bez podglądu „jako użytkownik” – cudzej poczty nie pokazujemy nawet superadminowi). */
export async function requireMailUser(): Promise<Guard<{ user: SessionUser }>> {
  const g = await requireUser()
  if (g.error) return g
  if (g.user.previewBy) return { error: jsonError(403, MT.errPreview) }
  return { user: g.user }
}

export async function requireMailAccount(accountId: string): Promise<Guard<{ user: SessionUser; account: MailAccountRow }>> {
  const g = await requireMailUser()
  if (g.error) return g
  try {
    return { user: g.user, account: await getOwnMailAccount(g.user.id, accountId) }
  } catch (e) {
    return { error: mailErrorResponse(e) }
  }
}

export function mailErrorResponse(e: unknown): NextResponse {
  if (e instanceof MailError) return NextResponse.json({ success: false, error: e.message, code: e.code ?? null }, { status: e.status, headers: { 'Cache-Control': 'no-store' } })
  console.error('[poczta]', e)
  return jsonError(500, MT.errGeneric)
}

export const noStore = { headers: { 'Cache-Control': 'no-store' } }
