import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { TaxObligation, TaxType, TaxObligationStatus, TaxAggregation } from '@/lib/types'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'

// GET /api/tax-obligations - pobierz zobowiązania podatkowe
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'), { view: 'finance' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    
    const company_id = searchParams.get('company_id')
    const month = searchParams.get('month')
    const tax_type = searchParams.get('tax_type')
    const aggregate = searchParams.get('aggregate') === 'true'
    
    let query = supabase
      .from('tax_obligations')
      .select('*, companies(id, name, nip)')
      .order('due_date', { ascending: true })
    
    if (company_id) {
      query = query.eq('company_id', company_id)
    }
    
    if (month) {
      query = query.eq('month', month)
    }
    
    if (tax_type) {
      query = query.eq('tax_type', tax_type)
    }
    
    const { data: obligations, error } = await query
    
    if (error) {
      console.error('[v0] Tax obligations fetch error:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    
    // Jeśli aggregate=true, zwróć zagregowane dane
    if (aggregate) {
      const aggregations = aggregateTaxObligations(obligations || [])
      return NextResponse.json({ 
        aggregations,
        total_pending: aggregations.reduce((sum, a) => sum + a.pending_amount, 0),
        total_paid: aggregations.reduce((sum, a) => sum + a.total_paid, 0),
      })
    }
    
    return NextResponse.json({ obligations })
    
  } catch (error) {
    console.error('[v0] Tax obligations error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/tax-obligations - dodaj zobowiązanie podatkowe
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'finance' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()
    
    const { company_id, month, tax_type, amount, due_date, notes, created_by_user_id } = body
    
    if (!company_id || !month || !tax_type || amount === undefined || !due_date) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }
    
    // Sprawdź czy zobowiązanie już istnieje (upsert)
    const { data: existing } = await supabase
      .from('tax_obligations')
      .select('id')
      .eq('company_id', company_id)
      .eq('month', month)
      .eq('tax_type', tax_type)
      .single()
    
    if (existing) {
      // Update existing
      const { data, error } = await supabase
        .from('tax_obligations')
        .update({
          amount,
          due_date,
          notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select()
        .single()
      
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
      
      return NextResponse.json({ obligation: data, updated: true })
    }
    
    // Insert new
    const { data, error } = await supabase
      .from('tax_obligations')
      .insert({
        company_id,
        month,
        tax_type,
        amount,
        due_date,
        notes,
        created_by_user_id,
        status: 'pending',
      })
      .select()
      .single()
    
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    
    return NextResponse.json({ obligation: data, created: true })
    
  } catch (error) {
    console.error('[v0] Tax obligation create error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// PATCH /api/tax-obligations - aktualizuj status płatności
export async function PATCH(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireRowCompanyAccess('tax_obligations', __b?.id, { permission: 'finance' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()
    
    const { id, status, paid_amount, paid_at } = body
    
    if (!id) {
      return NextResponse.json({ error: 'Missing obligation ID' }, { status: 400 })
    }
    
    const updateData: Partial<TaxObligation> = {
      updated_at: new Date().toISOString(),
    }
    
    if (status) updateData.status = status
    if (paid_amount !== undefined) updateData.paid_amount = paid_amount
    if (paid_at) updateData.paid_at = paid_at
    
    const { data, error } = await supabase
      .from('tax_obligations')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()
    
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    
    return NextResponse.json({ obligation: data })
    
  } catch (error) {
    console.error('[v0] Tax obligation update error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// Funkcja agregacji zobowiązań podatkowych
function aggregateTaxObligations(obligations: TaxObligation[]): TaxAggregation[] {
  const taxTypes: TaxType[] = ['VAT', 'PIT', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'OTHER']
  
  return taxTypes.map(taxType => {
    const typeObligations = obligations.filter(o => o.tax_type === taxType)
    
    const total_amount = typeObligations.reduce((sum, o) => sum + Number(o.amount), 0)
    const total_paid = typeObligations.reduce((sum, o) => sum + Number(o.paid_amount || 0), 0)
    const pending_amount = total_amount - total_paid
    
    const uniqueCompanies = new Set(typeObligations.map(o => o.company_id))
    const paidCompanies = new Set(
      typeObligations
        .filter(o => o.status === 'paid')
        .map(o => o.company_id)
    )
    
    return {
      tax_type: taxType,
      total_amount,
      total_paid,
      pending_amount,
      companies_count: uniqueCompanies.size,
      companies_paid_count: paidCompanies.size,
      obligations: typeObligations,
    }
  }).filter(a => a.total_amount > 0) // Usuń typy bez zobowiązań
}
