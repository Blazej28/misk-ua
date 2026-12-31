import { NextRequest, NextResponse } from 'next/server'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { clientEmails } from '@/lib/office/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { withCompany } from '@/lib/company-link'
import { dateLabel, periodLabel } from '@/lib/inspections/core'
import { buildView, getInspection, updateItemState } from '@/lib/inspections/store'
import { IS } from '@/lib/inspections/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/kontrole/[id]/prosba { note? } – prośba do klienta o brakujące dokumenty i oświadczenia:
 * powiadomienie w dzwonku firmy i mail do osób z dostępem do dokumentów (bez księgowych biura).
 * Pozycje dostają znaczek „poproszono”.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = createServiceRoleClient()
  const row = await getInspection(db, id)
  if (!row) return jsonError(404, IS.notFound)
  const g = await requireCompanyAccess(row.company_id, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy) return jsonError(403, IS.noAccess)
  const b = (await request.json().catch(() => ({}))) as { note?: unknown }
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null
  const view = await buildView(db, row)
  const missing = view.items.filter(i => i.status === 'missing' || i.status === 'requested')
  if (!missing.length) return NextResponse.json({ ok: true, count: 0 })
  const period = periodLabel(row.period_from, row.period_to)
  const title = IS.requestNotifTitle(row.title)
  const body = IS.requestNotifBody(
    missing.map(i => i.label),
    period,
    row.deadline ? dateLabel(row.deadline) : null,
    note,
  )
  const link = `/client/kontrole/${row.id}`
  const { error } = await db.from('client_notifications').insert({
    company_id: row.company_id,
    title,
    body,
    type: 'missing_documents',
    status: 'unread',
    metadata: { kind: 'inspection_request', inspection_id: row.id, link },
  })
  if (error) return jsonError(500, IS.noticeFailed)
  let emailed = 0
  // Powiadomienie w aplikacji zawsze, e-mail najwyżej 10 razy na godzinę od jednej osoby (audyt A1-06)
  if (emailConfigured() && !(await keyRateLimited('inspection-request-email', g.access.user.id, 10, 60 * 60_000))) {
    const to = (await clientEmails(row.company_id, 'documents')).filter(e => e !== g.access.user.email)
    if (to.length) {
      const base = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '')
      const r = await sendEmail({
        to,
        subject: title,
        text: body,
        html: notificationEmailHtml(title, body, {
          label: IS.requestEmailButton,
          url: withCompany(`${base}${link}`, row.company_id),
        }),
      })
      if (!('error' in r)) emailed = to.length
    }
  }
  const now = new Date().toISOString()
  await updateItemState(db, id, state => {
    for (const i of missing) state[i.key] = { ...(state[i.key] ?? {}), requested_at: now }
    return state
  })
  return NextResponse.json({ ok: true, count: missing.length, emailed })
}
