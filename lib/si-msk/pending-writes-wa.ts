import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { OFFICE_SUSPENDED_TEXT, personModuleBlocked, suspendedCompanyIds } from '@/lib/auth/company-access'
import { AT, CONFIRM_NO, CONFIRM_YES } from '@/lib/si-msk/assistant-actions-texts'
import { confirmReply } from '@/lib/si-msk/assistant-actions-core'
import { canUseSiMsk } from '@/lib/si-msk/scope'
import { normalizeText } from '@/lib/whatsapp/router'
import { cancelPendingWrites, claimPendingWrite, hasPendingWhatsAppWrite, runPendingWrite } from './pending-writes'
import { whatsappWriteTools } from './write-tools'

/**
 * WhatsApp: odpowiedź na pytanie MiSKi „Odpisz TAK, żeby zapisać” (delegacja, delegowanie – F-15).
 * TAK wykonuje ostatni przygotowany zapis (uprawnienia osoby w firmie zapisu sprawdzane od nowa),
 * NIE anuluje, każda inna wiadomość też go anuluje (i idzie dalej zwykłą drogą). null = nic nie czekało albo inna wiadomość.
 */
export async function answerPendingWhatsAppWrite(
  user: { id: string; companies: { id: string; role: string; permissions: readonly string[] }[] },
  body: string,
): Promise<string | null> {
  const db = createServiceRoleClient()
  if (!(await hasPendingWhatsAppWrite(db, user.id))) return null
  const ans = confirmReply(normalizeText(body), CONFIRM_YES, CONFIRM_NO)
  if (ans !== 'yes') {
    await cancelPendingWrites(db, user.id, { channel: 'whatsapp' })
    return ans === 'no' ? AT.pw.waCancelled : null
  }
  const row = await claimPendingWrite(db, { latestWhatsApp: true, userId: user.id })
  if (!row) return AT.pw.expired
  const m = user.companies.find(c => c.id === row.company_id)
  const blocked =
    !m || !canUseSiMsk(m.role)
      ? 'Nie masz już dostępu do MiSKi w tej firmie.'
      : ((await moduleDisabledMessage(row.company_id, 'si_msk')) ??
        (await personModuleBlocked(row.company_id, user.id, 'si_msk', false)) ??
        ((await suspendedCompanyIds(user.id, [row.company_id])).length ? OFFICE_SUSPENDED_TEXT : null))
  const tools = blocked
    ? {}
    : whatsappWriteTools({
        supabase: db,
        companyId: row.company_id,
        userId: user.id,
        permissions: m!.permissions,
        isSuperAdmin: false,
      })
  const r = await runPendingWrite(db, row, tools)
  return blocked && !r.ok ? blocked : r.text
}
