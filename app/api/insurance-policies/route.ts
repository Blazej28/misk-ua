import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanPolicyInput } from '@/lib/insurance/policy-input'
import { vehicleIdFromText, vehicleInCompany } from '@/lib/vehicles/policy-match'

// GET — lista polis dla firmy
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'), { view: 'finance', module: 'insurance' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const companyId = searchParams.get('company_id')
  const policyNumber = searchParams.get('policy_number')
  const month = searchParams.get('month') // Format: YYYY-MM — filtruj co płatne/wygasające w tym miesiącu

  if (!companyId) {
    return NextResponse.json({ error: 'company_id jest wymagane' }, { status: 400 })
  }

  try {
    let query = supabase
      .from('insurance_policies')
      .select('*')
      .eq('company_id', companyId)
      .order('end_date', { ascending: true })

    if (policyNumber) {
      query = query.ilike('policy_number', `%${policyNumber}%`)
    }

    if (month) {
      // Polisy które wygasają lub mają płatność w danym miesiącu
      const monthStart = `${month}-01`
      const monthEnd = `${month}-31`
      query = query.or(
        `end_date.gte.${monthStart},end_date.lte.${monthEnd},next_payment_date.gte.${monthStart},next_payment_date.lte.${monthEnd}`
      )
    }

    const { data, error } = await query

    if (error) throw error

    // Oblicz status każdej polisy dynamicznie
    const now = new Date()
    const in30days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)

    const policies = (data || []).map(p => {
      const endDate = new Date(p.end_date)
      let status = p.status
      if (status !== 'cancelled') {
        if (endDate < now) status = 'expired'
        else if (endDate <= in30days) status = 'expiring_soon'
        else status = 'active'
      }
      return { ...p, status }
    })

    return NextResponse.json({ policies })
  } catch (error) {
    console.error('[insurance-policies GET]', error)
    return NextResponse.json({ error: 'Błąd pobierania polis' }, { status: 500 })
  }
}

// POST — dodaj nową polisę
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'finance', module: 'insurance' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  try {
    const body = (await request.json()) as Record<string, unknown>
    const { fields, error: invalid } = cleanPolicyInput(body, false, String(body.company_id ?? ''))
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

    // Auto (moduł Pojazdy): wybrane w formularzu albo dopasowane po numerze rejestracyjnym w przedmiocie ubezpieczenia
    const companyId = String(body.company_id)
    let vehicleId: string | null | undefined = null
    if (body.vehicle_id !== undefined && body.vehicle_id !== null && body.vehicle_id !== '') {
      vehicleId = await vehicleInCompany(companyId, body.vehicle_id)
      if (vehicleId === undefined) return NextResponse.json({ error: 'Nie znaleziono auta' }, { status: 400 })
    } else vehicleId = await vehicleIdFromText(companyId, fields.insured_object as string | null, fields.notes as string | null)

    const { data, error } = await supabase
      .from('insurance_policies')
      .insert({
        ...fields,
        vehicle_id: vehicleId,
        status: 'active',
        company_id: String(body.company_id),
        created_by: __g.access.user.id,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (error) throw error
    return NextResponse.json({ policy: data, message: 'Polisa zapisana' })
  } catch (error) {
    console.error('[insurance-policies POST]', error)
    return NextResponse.json({ error: 'Błąd zapisu polisy' }, { status: 500 })
  }
}

// PATCH — aktualizuj polisę
export async function PATCH(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireRowCompanyAccess('insurance_policies', __b?.id, { permission: 'finance', module: 'insurance' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  try {
    const body = (await request.json()) as Record<string, unknown>
    const id = body.id as string | undefined
    if (!id) return NextResponse.json({ error: 'id jest wymagane' }, { status: 400 })
    const { fields, error: invalid } = cleanPolicyInput(body, true, __g.companyId)
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

    const updates: Record<string, unknown> = { ...fields, updated_at: new Date().toISOString() }
    if (body.vehicle_id !== undefined) {
      const v = await vehicleInCompany(String(__g.companyId), body.vehicle_id)
      if (v === undefined) return NextResponse.json({ error: 'Nie znaleziono auta' }, { status: 400 })
      updates.vehicle_id = v
    }
    // Nowa data końca (np. po odnowieniu): przypomnienia mają przyjść ponownie
    if (fields.end_date) {
      const { data: current } = await supabase.from('insurance_policies').select('end_date').eq('id', id).maybeSingle()
      if (current && current.end_date !== fields.end_date) {
        updates.reminder_month_sent_at = null
        updates.reminder_week_sent_at = null
      }
    }

    const { data, error } = await supabase
      .from('insurance_policies')
      .update(updates)
      .eq('id', id)
      .select()
      .single()

    if (error) throw error
    return NextResponse.json({ policy: data })
  } catch (error) {
    console.error('[insurance-policies PATCH]', error)
    return NextResponse.json({ error: 'Błąd aktualizacji' }, { status: 500 })
  }
}

// DELETE — usuń polisę
export async function DELETE(request: NextRequest) {
  const __g = await requireRowCompanyAccess('insurance_policies', new URL(request.url).searchParams.get('id'), { permission: 'finance', module: 'insurance' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id jest wymagane' }, { status: 400 })

  const { error } = await supabase.from('insurance_policies').delete().eq('id', id)
  if (error) return NextResponse.json({ error: 'Błąd usuwania' }, { status: 500 })
  return NextResponse.json({ success: true })
}
