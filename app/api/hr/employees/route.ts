import { apiError } from '@/lib/http/api-errors'
import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { sanitizeEmployeeInput } from '@/lib/hr/employee-fields'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { allRows, fetchAll } from '@/lib/supabase/fetch-all'
import { isRequestRepeat, parseRequestKey } from '@/lib/http/request-key'

/**
 * GET /api/hr/employees
 * Get employees list with optional search and filtering
 */
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), {
    permission: 'hr',
    module: 'hr',
  })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const searchParams = request.nextUrl.searchParams
    const companyId = searchParams.get('companyId')
    const auth = await requireHrAccess(companyId)
    if (auth.error) return auth.error
    const search = searchParams.get('search')

    let query = supabase.from('employees').select('*')

    query = query.eq('company_id', companyId!)

    if (search) {
      const searchTerm = `%${search
        .replace(/[%_,()"\\*]/g, ' ')
        .trim()
        .slice(0, 80)}%`
      query = query.or(`first_name.ilike.${searchTerm},last_name.ilike.${searchTerm},email.ilike.${searchTerm}`)
    }

    const { data, error } = await allRows(query.order('last_name', { ascending: true }))

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('Error:', error)
    return apiError(500, 'server')
  }
}

type SameEmployee = { id: string; first_name: string; last_name: string; status: string }

/** Pracownicy firmy z tym numerem PESEL, od najstarszej kartoteki. PESEL jest w bazie zaszyfrowany, więc porównuje program. */
async function samePesel(companyId: string, pesel: string): Promise<SameEmployee[]> {
  const rows = await fetchAll((from, to) =>
    createServiceRoleClient()
      .from('employees')
      .select('id, first_name, last_name, status, pesel')
      .eq('company_id', companyId)
      .not('pesel', 'is', null)
      .order('created_at')
      .order('id')
      .range(from, to),
  )
  return (rows as (SameEmployee & { pesel: string | null })[]).filter(r => String(r.pesel ?? '').trim() === pesel)
}

const duplicateEmployee = (e: SameEmployee) =>
  NextResponse.json(
    {
      error: `Pracownik z tym numerem PESEL jest już w Kadrach: ${e.first_name} ${e.last_name}${e.status === 'terminated' ? ' (zwolniony)' : ''}`,
      duplicate: true,
    },
    { status: 409 },
  )

/**
 * POST /api/hr/employees
 * Create a new employee
 */
export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const auth = await requireHrAccess(body?.company_id, { write: true })
    if (auth.error) return auth.error
    const user = auth.access.user

    const parsed = sanitizeEmployeeInput(body)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const companyId = String(body.company_id)
    const pesel = String((parsed.data as { pesel?: string | null }).pesel ?? '').trim()
    const again = body.confirm_duplicate === true
    if (pesel && !again) {
      const same = await samePesel(companyId, pesel)
      if (same.length) return duplicateEmployee(same[0])
    }
    const key = parseRequestKey(body.request_key)
    const { data, error } = await supabase
      .from('employees')
      .insert({
        ...parsed.data,
        company_id: companyId,
        created_by: user.id,
        request_key: key,
      })
      .select()
      .single()
    // Ponowienie po zerwanym połączeniu: kartoteka z pierwszej próby
    if (isRequestRepeat(error)) {
      const { data: saved, error: savedErr } = await supabase
        .from('employees')
        .select()
        .eq('company_id', companyId)
        .eq('request_key', key!)
        .maybeSingle()
      if (savedErr) throw savedErr
      return NextResponse.json(saved)
    }
    if (error) throw error
    // Ten sam PESEL zapisany w tej samej chwili (dwie karty, dwie osoby): zostaje starsza kartoteka
    if (pesel && !again) {
      const [first] = await samePesel(companyId, pesel)
      if (first && first.id !== data.id) {
        const { error: delErr } = await supabase.from('employees').delete().eq('id', data.id)
        if (delErr) throw delErr
        return duplicateEmployee(first)
      }
    }

    return NextResponse.json(data)
  } catch (error) {
    console.error('Error:', error)
    return apiError(500, 'server')
  }
}
