import { NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canManage, canSendAs } from './core'
import { getSettings, type CommSettings } from './server'
import { CC_T } from './texts'

export type CommNeed = 'view' | 'send' | 'manage'

/**
 * Dostęp do komunikacji firmy z klientami. To kanał przedsiębiorcy: domyślnie Właściciel, Administrator i Fakturzysta
 * (lista ról w ustawieniach). Księgowa (biuro) nie widzi tej komunikacji, chyba że firma ją dopisze.
 * Superadmin może tylko podejrzeć (pomoc techniczna), nigdy nie wysyła w imieniu firmy.
 */
export async function commGuard(
  companyId: string | null | undefined,
  need: CommNeed,
): Promise<
  | {
      error?: undefined
      companyId: string
      user: { id: string; name: string }
      role: string | null
      isSuperAdmin: boolean
      settings: CommSettings
    }
  | { error: NextResponse }
> {
  const g = await requireCompanyAccess(companyId, { write: need !== 'view' })
  if (g.error) return { error: g.error }
  const a = g.access
  const settings = await getSettings(companyId!)
  const role = a.role
  const manage = canManage(role)
  const send = canSendAs(role, settings.allowed_roles, a.isSuperAdmin)
  const ok = need === 'manage' ? manage : need === 'send' ? send : send || manage || a.isSuperAdmin
  if (!ok)
    return {
      error: NextResponse.json({ error: need === 'manage' ? CC_T.err.onlyAdmin : CC_T.err.noRole }, { status: 403 }),
    }
  return {
    companyId: companyId!,
    user: { id: a.user.id, name: a.user.name || a.user.email },
    role,
    isSuperAdmin: a.isSuperAdmin,
    settings,
  }
}
