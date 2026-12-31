import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

// GET /api/company-phones - pobiera numery telefonów dla firmy
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'))
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const phoneNumber = searchParams.get('phone_number')

    let query = supabase.from('company_phones').select('*')

    if (companyId) {
      query = query.eq('company_id', companyId)
    }

    if (phoneNumber) {
      // Znajdź wszystkie firmy powiązane z numerem
      query = query.eq('phone_number', phoneNumber)
    }

    const { data, error } = await query.order('is_primary', { ascending: false })

    if (error) {
      console.error('Error fetching company phones:', error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    }

    return NextResponse.json({ phones: data })
  } catch (error) {
    console.error('Error in company-phones GET:', error)
    return apiError(500, 'server')
  }
}

// POST /api/company-phones - dodaje numer telefonu do firmy
export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'team', write: true })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()

    const { company_id, phone_number, contact_name, is_primary, receives_whatsapp, can_send_documents, notes } = body

    if (!company_id || !phone_number) {
      return NextResponse.json({ error: 'company_id and phone_number are required' }, { status: 400 })
    }

    // Normalizuj numer telefonu
    const normalizedPhone = phone_number.replace(/\s+/g, '').replace(/^00/, '+')

    // Jeśli to główny numer, usuń flagę is_primary z innych numerów tej firmy
    if (is_primary) {
      await supabase.from('company_phones').update({ is_primary: false }).eq('company_id', company_id)
    }

    const { data, error } = await supabase
      .from('company_phones')
      .upsert(
        {
          company_id,
          phone_number: normalizedPhone,
          contact_name,
          is_primary: is_primary ?? false,
          receives_whatsapp: receives_whatsapp ?? true,
          can_send_documents: can_send_documents ?? true,
          notes,
          updated_at: new Date().toISOString(),
        },
        {
          onConflict: 'company_id,phone_number',
        },
      )
      .select()
      .single()

    if (error) {
      console.error('Error adding company phone:', error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    }

    return NextResponse.json({ phone: data })
  } catch (error) {
    console.error('Error in company-phones POST:', error)
    return apiError(500, 'server')
  }
}

// DELETE /api/company-phones - usuwa powiązanie numeru z firmą
export async function DELETE(request: NextRequest) {
  {
    const __sp = new URL(request.url).searchParams
    const __g = __sp.get('id')
      ? await requireRowCompanyAccess('company_phones', __sp.get('id'), { permission: 'team', write: true })
      : await requireCompanyAccess(__sp.get('company_id'), { permission: 'team', write: true })
    if (__g.error) return __g.error
  }
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const companyId = searchParams.get('company_id')
    const phoneNumber = searchParams.get('phone_number')

    if (id) {
      const { error } = await supabase.from('company_phones').delete().eq('id', id)

      if (error) {
        return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
      }
    } else if (companyId && phoneNumber) {
      const { error } = await supabase
        .from('company_phones')
        .delete()
        .eq('company_id', companyId)
        .eq('phone_number', phoneNumber)

      if (error) {
        return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
      }
    } else {
      return NextResponse.json({ error: 'id or (company_id and phone_number) required' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error in company-phones DELETE:', error)
    return apiError(500, 'server')
  }
}
