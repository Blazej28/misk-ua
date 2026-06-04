import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

// GET — lista polis dla firmy
export async function GET(request: NextRequest) {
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
  const supabase = createServiceRoleClient()
  try {
    const body = await request.json()
    const { company_id, policy_number, policy_type, insurer_name, start_date, end_date, premium_amount } = body

    if (!company_id || !policy_number || !policy_type || !insurer_name || !start_date || !end_date) {
      return NextResponse.json(
        { error: 'Wymagane pola: company_id, policy_number, policy_type, insurer_name, start_date, end_date' },
        { status: 400 }
      )
    }

    const { data, error } = await supabase
      .from('insurance_policies')
      .insert({ ...body, updated_at: new Date().toISOString() })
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
  const supabase = createServiceRoleClient()
  try {
    const body = await request.json()
    const { id, ...updates } = body
    if (!id) return NextResponse.json({ error: 'id jest wymagane' }, { status: 400 })

    const { data, error } = await supabase
      .from('insurance_policies')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()

    if (error) throw error
    return NextResponse.json({ policy: data })
  } catch (error) {
    return NextResponse.json({ error: 'Błąd aktualizacji' }, { status: 500 })
  }
}

// DELETE — usuń polisę
export async function DELETE(request: NextRequest) {
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id jest wymagane' }, { status: 400 })

  const { error } = await supabase.from('insurance_policies').delete().eq('id', id)
  if (error) return NextResponse.json({ error: 'Błąd usuwania' }, { status: 500 })
  return NextResponse.json({ success: true })
}
