import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { emailConfigured, parseEmails } from '@/lib/email/send'
import { DEFAULT_TEMPLATES, TEMPLATE_VARIABLES } from '@/lib/invoicing/invoice-email'

export const dynamic = 'force-dynamic'

const FIELDS =
  'email_subject, email_body, email_reply_to, email_copy_to_self, reminders_enabled, reminder_before_days, reminder_after_days, reminder_subject, reminder_body, seller_email'

/** GET /api/invoicing/settings/email?company_id=… — szablony e-mail i przypomnienia. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('invoice_settings')
    .select(FIELDS)
    .eq('company_id', companyId!)
    .maybeSingle()
  if (error) return dbError(error.message)
  const d = (data ?? {}) as Record<string, unknown>
  return NextResponse.json({
    configured: emailConfigured(),
    defaults: DEFAULT_TEMPLATES,
    variables: TEMPLATE_VARIABLES,
    settings: {
      email_subject: d.email_subject ?? '',
      email_body: d.email_body ?? '',
      email_reply_to: d.email_reply_to ?? '',
      email_copy_to_self: !!d.email_copy_to_self,
      reminders_enabled: !!d.reminders_enabled,
      reminder_before_days: d.reminder_before_days ?? 3,
      reminder_after_days: d.reminder_after_days ?? [1, 7, 14],
      reminder_subject: d.reminder_subject ?? '',
      reminder_body: d.reminder_body ?? '',
      seller_email: d.seller_email ?? '',
    },
  })
}

/** PUT /api/invoicing/settings/email — zapis (puste szablony = domyślne). */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = body.company_id as string | undefined
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const str = (v: unknown, max = 20000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const reply = str(body.email_reply_to, 200)
  if (reply && parseEmails(reply).bad.length)
    return NextResponse.json({ error: 'Nieprawidłowy adres „Odpowiedz do”' }, { status: 400 })
  const before = Math.round(Number(body.reminder_before_days ?? 0))
  const after = (
    Array.isArray(body.reminder_after_days)
      ? body.reminder_after_days
      : String(body.reminder_after_days ?? '').split(/[\s,;]+/)
  )
    .map(v => Math.round(Number(v)))
    .filter(n => Number.isFinite(n) && n > 0 && n <= 365)
  const row = {
    company_id: companyId,
    email_subject: str(body.email_subject, 300),
    email_body: str(body.email_body),
    email_reply_to: reply,
    email_copy_to_self: !!body.email_copy_to_self,
    reminders_enabled: !!body.reminders_enabled,
    reminder_before_days: Number.isFinite(before) ? Math.min(Math.max(before, 0), 60) : 3,
    reminder_after_days: [...new Set(after)].sort((a, b) => a - b).slice(0, 10),
    reminder_subject: str(body.reminder_subject, 300),
    reminder_body: str(body.reminder_body),
    updated_at: new Date().toISOString(),
  }
  const { error } = await createServiceRoleClient().from('invoice_settings').upsert(row, { onConflict: 'company_id' })
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
