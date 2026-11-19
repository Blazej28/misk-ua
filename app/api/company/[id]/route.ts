import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

interface UpdateCompanyRequest {
  name?: string
  regon?: string
  krs?: string
  address?: string
  street?: string
  city?: string
  postal_code?: string
  voivodeship?: string
  tax_form?: 'vat' | 'ryczalt' | 'kpir'
  vat_payer?: boolean
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const companyId = id
    const body: UpdateCompanyRequest = await request.json()

    if (!companyId) {
      return NextResponse.json(
        { error: 'ID firmy jest wymagane' },
        { status: 400 }
      )
    }

    const supabase = await createClient()

    // Sprawdź czy firma istnieje
    const { data: existingCompany, error: fetchError } = await supabase
      .from('companies')
      .select('id, name, nip')
      .eq('id', companyId)
      .single()

    if (fetchError || !existingCompany) {
      console.error('[v0] Company not found:', companyId, fetchError)
      return NextResponse.json(
        { error: 'Firma nie znaleziona' },
        { status: 404 }
      )
    }

    // Przygotuj dane do aktualizacji
    const updateData: Record<string, any> = {}
    
    if (body.name !== undefined) updateData.name = body.name
    if (body.regon !== undefined) updateData.regon = body.regon || null
    if (body.krs !== undefined) updateData.krs = body.krs || null
    if (body.address !== undefined) updateData.address = body.address || null
    if (body.street !== undefined) updateData.street = body.street || null
    if (body.city !== undefined) updateData.city = body.city || null
    if (body.postal_code !== undefined) updateData.postal_code = body.postal_code || null
    if (body.voivodeship !== undefined) updateData.voivodeship = body.voivodeship || null
    if (body.tax_form !== undefined) updateData.tax_form = body.tax_form
    if (body.vat_payer !== undefined) updateData.vat_payer = body.vat_payer
    
    // Dodaj timestamp aktualizacji
    updateData.updated_at = new Date().toISOString()

    // Aktualizuj firmę
    const { data: updatedCompany, error: updateError } = await supabase
      .from('companies')
      .update(updateData)
      .eq('id', companyId)
      .select()
      .single()

    if (updateError) {
      console.error('[v0] Error updating company:', updateError)
      return NextResponse.json(
        { error: 'Błąd podczas aktualizacji firmy: ' + updateError.message },
        { status: 500 }
      )
    }

    console.log(`[v0] Updated company: ${updatedCompany.name} (${updatedCompany.nip})`)

    return NextResponse.json({
      success: true,
      company: updatedCompany,
      message: `Dane firmy "${updatedCompany.name}" zostały zaktualizowane`,
    })

  } catch (error) {
    console.error('[v0] Error in update company API:', error)
    return NextResponse.json(
      { error: 'Wystąpił nieoczekiwany błąd' },
      { status: 500 }
    )
  }
}

// GET - pobierz dane konkretnej firmy
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const companyId = id

    if (!companyId) {
      return NextResponse.json(
        { error: 'ID firmy jest wymagane' },
        { status: 400 }
      )
    }

    const supabase = await createClient()

    const { data: company, error } = await supabase
      .from('companies')
      .select('*')
      .eq('id', companyId)
      .single()

    if (error || !company) {
      console.error('[v0] Company not found:', error)
      return NextResponse.json(
        { error: 'Firma nie znaleziona' },
        { status: 404 }
      )
    }

    return NextResponse.json({ success: true, company })

  } catch (error) {
    console.error('[v0] Error in get company API:', error)
    return NextResponse.json(
      { error: 'Wystąpił błąd' },
      { status: 500 }
    )
  }
}

// DELETE - usuń firmę (tylko jeśli nie ma przypisanych użytkowników)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const companyId = id

    if (!companyId) {
      return NextResponse.json(
        { error: 'ID firmy jest wymagane' },
        { status: 400 }
      )
    }

    const supabase = await createClient()

    // Sprawdź czy firma istnieje
    const { data: company, error: fetchError } = await supabase
      .from('companies')
      .select('id, name')
      .eq('id', companyId)
      .single()

    if (fetchError || !company) {
      return NextResponse.json(
        { error: 'Firma nie znaleziona' },
        { status: 404 }
      )
    }

    // Sprawdź czy są przypisani użytkownicy
    const { data: companyUsers, error: usersError } = await supabase
      .from('company_users')
      .select('id')
      .eq('company_id', companyId)

    if (!usersError && companyUsers && companyUsers.length > 0) {
      return NextResponse.json(
        { error: 'Nie można usunąć firmy - są do niej przypisani użytkownicy' },
        { status: 400 }
      )
    }

    // Usuń firmę
    const { error: deleteError } = await supabase
      .from('companies')
      .delete()
      .eq('id', companyId)

    if (deleteError) {
      console.error('[v0] Error deleting company:', deleteError)
      return NextResponse.json(
        { error: 'Błąd podczas usuwania firmy: ' + deleteError.message },
        { status: 500 }
      )
    }

    console.log(`[v0] Deleted company: ${company.name}`)

    return NextResponse.json({
      success: true,
      message: `Firma "${company.name}" została usunięta`,
    })

  } catch (error) {
    console.error('[v0] Error in delete company API:', error)
    return NextResponse.json(
      { error: 'Wystąpił błąd' },
      { status: 500 }
    )
  }
}
