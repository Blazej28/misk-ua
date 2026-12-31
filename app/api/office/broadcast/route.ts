import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { checkFiles } from '@/lib/messages/access'
import { filesFromForm } from '@/lib/messages/service'
import { isDemoRequest } from '@/lib/demo/guard'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { BUILTIN_TEMPLATES, rateLimitError, validateBroadcast } from '@/lib/office/broadcast-core'
import {
  broadcastCompanyIds,
  broadcastHistory,
  loadBroadcastClients,
  planBroadcast,
  recentBroadcastTimes,
  sendBroadcast,
} from '@/lib/office/broadcast-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const missing = (m: string | undefined) =>
  /office_broadcast/.test(m ?? '') && /does not exist|schema cache/.test(m ?? '')

/** GET /api/office/broadcast – klienci do wyboru (z liczbą osób w rolach), szablony i historia komunikatów. */
export async function GET() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  try {
    const ids = await broadcastCompanyIds(u.user, u.scope)
    const [clients, history, own] = await Promise.all([
      loadBroadcastClients(ids, u.user.id),
      broadcastHistory(u.user.id).catch(() => []),
      createServiceRoleClient()
        .from('office_broadcast_templates')
        .select('id, name, subject, body, updated_at')
        .eq('owner_user_id', u.user.id)
        .order('name'),
    ])
    return NextResponse.json(
      {
        success: true,
        me: u.user.id,
        clients,
        history,
        templates: [
          ...((own.data ?? []) as { id: string; name: string; subject: string; body: string }[]).map(t => ({
            ...t,
            own: true,
          })),
          ...BUILTIN_TEMPLATES.map(t => ({ ...t, own: false })),
        ],
        migrationMissing: !!own.error && missing(own.error.message),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return jsonError(
      safeErrorStatus((e as Error).message),
      safeErrorText((e as Error).message) || 'Nie udało się pobrać klientów',
    )
  }
}

/**
 * POST /api/office/broadcast (multipart): subject, body, companyIds (JSON), roles (JSON), sendEmail, files[], dryRun
 * dryRun=true – tylko podgląd: ile firm, osób i e-maili, które firmy pominięte. Bez dryRun – wysyłka.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel({ write: true })
  if (u.error) return u.error
  const fd = await request.formData().catch(() => null)
  if (!fd) return apiError(400, 'invalid_form')
  const parse = (k: string) => {
    try {
      return JSON.parse(String(fd.get(k) ?? '[]'))
    } catch {
      return []
    }
  }
  const input = validateBroadcast({
    subject: fd.get('subject'),
    body: fd.get('body'),
    companyIds: parse('companyIds'),
    roles: parse('roles'),
    sendEmail: fd.get('sendEmail') === 'true',
  })
  if ('error' in input) return jsonError(400, input.error)
  const allowed = new Set(await broadcastCompanyIds(u.user, u.scope))
  if (input.companyIds.some(id => !allowed.has(id))) return jsonError(403, 'Można pisać tylko do swoich klientów')
  const files = filesFromForm(fd)
  const fileErr = checkFiles(files)
  if (fileErr) return jsonError(400, fileErr)

  try {
    if (fd.get('dryRun') === 'true') {
      const plans = await planBroadcast(u.user, input)
      const ok = plans.filter(p => !p.duplicate && p.recipients.length)
      const emails = new Set(ok.flatMap(p => p.recipients.map(r => r.email?.toLowerCase()).filter(Boolean)))
      return NextResponse.json({
        success: true,
        companies: ok.length,
        recipients: ok.reduce((s, p) => s + p.recipients.length, 0),
        emails: input.sendEmail ? emails.size : 0,
        duplicates: plans.filter(p => p.duplicate).map(p => p.company.name),
        noRecipients: plans.filter(p => !p.duplicate && !p.recipients.length).map(p => p.company.name),
        sample: ok.slice(0, 5).map(p => p.company.name),
        demo: await isDemoRequest(),
      })
    }
    const limit = rateLimitError(await recentBroadcastTimes(u.user.id))
    if (limit) return jsonError(429, limit)
    const res = await sendBroadcast(u.user, input, files)
    return NextResponse.json({ success: true, ...res })
  } catch (e) {
    const m = (e as Error).message
    if (missing(m))
      return jsonError(503, 'Funkcja czeka na aktualizację bazy danych (migracja 339). Spróbuj za kilka minut.')
    return jsonError(safeErrorStatus(m), safeErrorText(m) || 'Nie udało się wysłać komunikatu')
  }
}
