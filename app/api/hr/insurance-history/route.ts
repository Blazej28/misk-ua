import { apiError } from '@/lib/http/api-errors'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { emailConfigured, sendEmail, EMAIL_NOT_CONFIGURED } from '@/lib/email/send'
import { brandedFrom, companyEmailHtml } from '@/lib/email/brand-layout'
import { HISTORY_LINK_DAYS, cleanPeriods, historyRequestMessage, newHistoryToken } from '@/lib/hr/insurance-history'
import { waitingPeriodEnd } from '@/lib/hr/sickness'
import { countsForSickness, seniorityKind, senioritySummary } from '@/lib/hr/seniority'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

async function employeeOf(companyId: string, employeeId: string) {
  const { data } = await createServiceRoleClient()
    .from('employees')
    .select('id, first_name, last_name, email, phone, hire_date, waiting_exempt')
    .eq('id', employeeId)
    .eq('company_id', companyId)
    .maybeSingle()
  return data
}

/** GET ?companyId&employeeId – okresy ubezpieczenia, zwolnienie z okresu wyczekiwania, ostatnia prośba. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const emp = await employeeOf(companyId!, sp.get('employeeId') ?? '')
  if (!emp) return apiError(404, 'employee_not_found')
  const supabase = createServiceRoleClient()
  const periodsQuery = (cols: string) =>
    supabase.from('insurance_periods').select(cols).eq('employee_id', emp.id).order('date_from')
  const [first, { data: req }] = await Promise.all([
    periodsQuery('id, date_from, date_to, payer, source, created_at, kind, document'),
    supabase
      .from('insurance_history_requests')
      .select('created_at, expires_at, completed_at')
      .eq('employee_id', emp.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  // bez skryptu bazy 160 nie ma kolumn kind/document – wtedy wszystkie okresy to umowa o pracę
  const kindsReady = !first.error
  const periods = (
    kindsReady ? first.data : (await periodsQuery('id, date_from, date_to, payer, source, created_at')).data
  ) as
    | {
        id: string
        date_from: string
        date_to: string | null
        payer: string | null
        source: string
        kind?: string | null
        document?: string | null
      }[]
    | null
  const exempt = emp.waiting_exempt === 'graduate' || emp.waiting_exempt === 'ten_years'
  const paidFrom = waitingPeriodEnd({
    start: emp.hire_date,
    periods: (periods ?? []).filter(p => countsForSickness(p.kind)).map(p => ({ from: p.date_from, to: p.date_to })),
    exempt,
  })
  return NextResponse.json(
    {
      periods: periods ?? [],
      waiting_exempt: emp.waiting_exempt,
      hire_date: emp.hire_date,
      paid_from: paidFrom,
      request: req ?? null,
      email: emp.email,
      kinds_ready: kindsReady,
      seniority: senioritySummary({
        periods: (periods ?? []).map(p => ({ from: p.date_from, to: p.date_to, kind: p.kind ?? 'employment' })),
        hireDate: emp.hire_date,
        today: todayInCountry(),
      }),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { company_id, employee_id, action }
 *  - add: { periods: [{from,to,payer}] } – dopisuje okresy (ręcznie albo z odczytu pliku),
 *  - delete: { id },
 *  - exempt: { value: 'graduate' | 'ten_years' | null },
 *  - request: { email? } – link dla pracownika (30 dni), opcjonalnie e-mailem.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const emp = await employeeOf(companyId, String(body.employee_id ?? ''))
  if (!emp) return apiError(404, 'employee_not_found')
  const supabase = createServiceRoleClient()
  const userId = auth.access.user.id

  if (body.action === 'add') {
    const list = cleanPeriods(
      (Array.isArray(body.periods) ? body.periods : []).slice(0, 100).map((p: Record<string, unknown>) => ({
        from: DATE.test(String(p.from ?? '')) ? String(p.from) : null,
        to: DATE.test(String(p.to ?? '')) ? String(p.to) : null,
        payer: typeof p.payer === 'string' ? p.payer : null,
      })),
    )
    if (!list.length) return jsonError(400, 'Podaj okres od–do')
    const kind = seniorityKind(body.kind)
    const document =
      typeof body.document === 'string' && body.document.trim() ? body.document.trim().slice(0, 120) : null
    const rows = list.map(p => ({
      company_id: companyId,
      employee_id: emp.id,
      date_from: p.from,
      date_to: p.to,
      payer: p.payer,
      source: body.source === 'file' ? 'file' : 'manual',
      created_by: userId,
    }))
    let { error } = await supabase.from('insurance_periods').insert(rows.map(r => ({ ...r, kind, document })))
    if (error && /kind|document/.test(error.message)) {
      if (kind !== 'employment' || document)
        return jsonError(
          503,
          'Rodzaje okresów do stażu czekają na uruchomienie skryptu bazy 160. Na razie można dodać okres umowy o pracę.',
        )
      ;({ error } = await supabase.from('insurance_periods').insert(rows))
    }
    if (error) return jsonError(500, error.message)
    return NextResponse.json({ ok: true, added: list.length })
  }
  if (body.action === 'delete') {
    const { error } = await supabase
      .from('insurance_periods')
      .delete()
      .eq('id', String(body.id ?? ''))
      .eq('employee_id', emp.id)
    if (error) return jsonError(safeErrorStatus(error.message), safeErrorText(error.message))
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'exempt') {
    const v = body.value === 'graduate' || body.value === 'ten_years' ? body.value : null
    const { error } = await supabase.from('employees').update({ waiting_exempt: v }).eq('id', emp.id)
    if (error) return jsonError(500, error.message)
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'request') {
    const token = newHistoryToken()
    const expires = new Date(Date.now() + HISTORY_LINK_DAYS * 86_400_000).toISOString()
    const { error } = await supabase
      .from('insurance_history_requests')
      .insert({ company_id: companyId, employee_id: emp.id, token, expires_at: expires, created_by: userId })
    if (error) return jsonError(500, error.message)
    const { data: company } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle()
    const url = `${baseUrl()}/historia-ubezpieczen/${token}`
    const message = historyRequestMessage({
      company: (company?.name as string) || 'Firma',
      employee: `${emp.first_name} ${emp.last_name}`.trim(),
      url,
      days: HISTORY_LINK_DAYS,
    })
    let emailed = false
    const email = typeof body.email === 'string' ? body.email.trim() : ''
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return apiError(400, 'invalid_email')
      if (!emailConfigured()) return jsonError(400, EMAIL_NOT_CONFIGURED)
      // E-mail na dowolny adres: limit na osobę, nie na IP (audyt A1-06, F1-03)
      if (await keyRateLimited('hr-email', auth.access.user.id, 30, 60 * 60_000))
        return jsonError(429, 'Za dużo wysłanych e-maili w ciągu godziny – spróbuj później albo skopiuj link.')
      const res = await sendEmail({
        from: company?.name ? brandedFrom(company.name as string) : undefined,
        to: [email],
        replyTo: auth.access.user.email ?? null,
        subject: `Historia ubezpieczeń – prośba od ${(company?.name as string) || 'pracodawcy'}`,
        text: message,
        html: companyEmailHtml((company?.name as string) || '', message, { label: 'Wgraj historię ubezpieczeń', url }),
      })
      if ('error' in res) {
        console.error('[email]', res.error)
        return jsonError(502, 'Nie udało się wysłać e-maila. Spróbuj ponownie za chwilę.')
      }
      emailed = true
    }
    return NextResponse.json({ url, message, expires_at: expires, emailed, phone: emp.phone ?? null })
  }
  return apiError(400, 'unknown_action')
}
