import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { isDemoRequest } from '@/lib/demo/guard'
import { mailErrorResponse, noStore, requireMailUser } from '@/lib/mail/api'
import { apiError } from '@/lib/http/api-errors'
import { MailError } from '@/lib/mail/types'
import { MAX_CONTACTS, cleanEmail } from '@/lib/mailing/core'
import { replyToContact } from '@/lib/mailing/run'
import {
  MailingError,
  acceptReply,
  blockContacts,
  deleteTemplate,
  importContacts,
  mailingHistory,
  mailingState,
  queueContacts,
  removeContacts,
  saveSettings,
  saveTemplate,
  setContactSource,
  unqueueContacts,
} from '@/lib/mailing/server'
import { isTeamAdminRole } from '@/lib/team'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const UUID = /^[0-9a-f-]{36}$/i

/** Właściciel albo Administrator firmy, bez podglądu „jako użytkownik” (mailing idzie z własnej skrzynki osoby). */
async function access(companyId: string | null, write = false) {
  const g = await requireMailUser()
  if (g.error) return { error: g.error }
  const a = await requireCompanyAccess(companyId, { view: 'team', write })
  if (a.error) return { error: a.error }
  if (!a.access.isSuperAdmin && !isTeamAdminRole(a.access.role))
    return { error: jsonError(403, 'Listę mailingową prowadzi Właściciel albo Administrator firmy') }
  return { user: g.user, companyId: companyId! }
}

function fail(e: unknown) {
  if (e instanceof MailingError) return jsonError(e.status, e.message)
  if (e instanceof MailError) return mailErrorResponse(e)
  if (isMissingTable(e as { message?: string }))
    return jsonError(503, 'Lista mailingowa czeka na aktualizację bazy danych. Spróbuj za kilka minut')
  console.error('[mailing]', e)
  return jsonError(500, 'Nie udało się. Spróbuj jeszcze raz')
}

/** GET /api/poczta/mailing?companyId= – cała lista; &history=1 [&email=] – historia wysyłek i odpowiedzi. */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const g = await access(p.get('companyId'))
  if (g.error) return g.error
  try {
    if (p.get('history')) {
      const email = p.has('email') ? cleanEmail(p.get('email')) : null
      if (p.has('email') && !email) return jsonError(400, 'Nie znaleziono adresu')
      return NextResponse.json({ history: await mailingHistory(g.companyId, email) }, noStore)
    }
    return NextResponse.json(await mailingState(g.user.id, g.companyId), noStore)
  } catch (e) {
    return fail(e)
  }
}

/** POST /api/poczta/mailing { companyId, action, … } – zmiany na liście. Pytania i oferty wysyła cron /api/cron/mailing, a odpowiedzi w rozmowie „reply”. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const g = await access(typeof b.companyId === 'string' ? b.companyId : null, true)
  if (g.error) return g.error
  if (await isDemoRequest()) return jsonError(403, 'W demo lista mailingowa nic nie wysyła')
  const { user, companyId } = g
  const ids = (Array.isArray(b.ids) ? b.ids : [])
    .filter((x): x is string => typeof x === 'string' && UUID.test(x))
    .slice(0, MAX_CONTACTS)
  try {
    let result: Record<string, unknown> = {}
    switch (b.action) {
      case 'import':
        result = await importContacts(user.id, companyId, b.rows)
        break
      case 'queue':
        result = await queueContacts(user.id, companyId, ids, b.risk === true)
        break
      case 'unqueue':
        await unqueueContacts(companyId, ids)
        break
      case 'remove':
        await removeContacts(companyId, ids)
        break
      case 'source':
        await setContactSource(companyId, ids, String(b.source ?? ''))
        break
      case 'decide':
        if (ids.length !== 1) return jsonError(400, 'Wybierz jeden adres')
        if (b.agreed === true) await acceptReply(companyId, ids[0], user.name || user.email)
        else await blockContacts(user.id, companyId, ids)
        break
      case 'block':
        result = await blockContacts(user.id, companyId, ids)
        break
      case 'reply':
        if (ids.length !== 1) return jsonError(400, 'Wybierz jeden adres')
        await replyToContact(user.id, companyId, ids[0], b.text, b.seenId)
        break
      case 'settings':
        await saveSettings(user.id, companyId, b)
        break
      case 'template':
        if (b.id !== undefined && !(typeof b.id === 'string' && UUID.test(b.id)))
          return jsonError(400, 'Nie znaleziono szablonu')
        result = { id: await saveTemplate(companyId, b) }
        break
      case 'template-delete':
        if (!(typeof b.id === 'string' && UUID.test(b.id))) return jsonError(400, 'Nie znaleziono szablonu')
        await deleteTemplate(companyId, b.id)
        break
      default:
        return apiError(400, 'unknown_operation')
    }
    return NextResponse.json({ ...result, state: await mailingState(user.id, companyId) }, noStore)
  } catch (e) {
    return fail(e)
  }
}
