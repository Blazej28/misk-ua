import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { WORKER_COLUMNS } from '@/lib/hr/attendance/server'
import { monthRowSchema } from '@/lib/hr/attendance/rows-schema'
import { parsePeriod } from '@/lib/hr/attendance/calendar'

export const dynamic = 'force-dynamic'

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())

/**
 * Zestawienie miesiąca: zapisane godziny + kartoteka + dane firmy do wydruku.
 * Gdy miesiąca jeszcze nie zapisano, zwraca podpowiedzi z poprzedniego (miejscowość, nazwa, numeracja).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const period = sp.get('period') ?? ''
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  if (!parsePeriod(period)) return apiError(400, 'invalid_month')
  const supabase = createServiceRoleClient()
  const [{ data: month }, { data: workers }, { data: company }, { data: prev }] = await Promise.all([
    supabase.from('attendance_months').select('*').eq('company_id', companyId!).eq('period', period).maybeSingle(),
    supabase
      .from('attendance_workers')
      .select(WORKER_COLUMNS)
      .eq('company_id', companyId!)
      .order('last_name')
      .order('first_name'),
    supabase.from('companies').select('name, address, city, postal_code').eq('id', companyId!).maybeSingle(),
    supabase
      .from('attendance_months')
      .select('period, place, employer_name, employer_address, rows')
      .eq('company_id', companyId!)
      .lt('period', period)
      .order('period', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  const city = company?.city ? titleCase(company.city as string) : ''
  const defaults = {
    place: prev?.place || city,
    employer_name: prev?.employer_name || (company?.name as string) || '',
    employer_address: prev?.employer_address || [company?.address].filter(Boolean).join(''),
    previous_rows: prev?.rows ?? [],
    previous_period: prev?.period ?? null,
  }
  return NextResponse.json({ month: month ?? null, workers: workers ?? [], defaults })
}

const putSchema = z.object({
  company_id: z.string().min(1),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  issue_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  place: z.string().max(100).nullable().optional(),
  employer_name: z.string().max(300).nullable().optional(),
  employer_address: z.string().max(300).nullable().optional(),
  first_number: z.coerce.number().int().min(1).max(100000).default(1),
  rows: z.array(monthRowSchema).max(500),
  source_text: z.string().max(10000).nullable().optional(),
})

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const auth = await requireHrAccess(body?.company_id, { write: true })
  if (auth.error) return auth.error
  const parsed = putSchema.safeParse(body)
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane')
  const m = parsed.data
  const supabase = createServiceRoleClient()
  // tylko osoby z kartoteki tej firmy
  const ids = [...new Set(m.rows.map(r => r.worker_id))]
  if (ids.length) {
    const { data: own } = await supabase
      .from('attendance_workers')
      .select('id')
      .eq('company_id', m.company_id)
      .in('id', ids)
    const ok = new Set((own ?? []).map(r => r.id as string))
    if (ids.some(id => !ok.has(id))) return jsonError(400, 'Lista zawiera osobę spoza kartoteki firmy')
  }
  const { data, error } = await supabase
    .from('attendance_months')
    .upsert(
      {
        ...m,
        updated_at: new Date().toISOString(),
        created_by: auth.access.user.id,
      },
      { onConflict: 'company_id,period' },
    )
    .select('*')
    .single()
  if (error) return jsonError(500, 'Nie udało się zapisać miesiąca')
  return NextResponse.json({ month: data })
}
