import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { ensureIndustryCategories } from '@/lib/invoicing/categories'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { softDeleteCompany } from '@/lib/company-lifecycle'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { normalizeTaxForm, parseTaxFields } from '@/lib/tax-forms'
import { recordTaxFormChange } from '@/lib/tax-form-years/server'
import { isAccountantFor } from '@/lib/tax/access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

interface UpdateCompanyRequest {
  name?: string
  regon?: string
  krs?: string
  address?: string
  street?: string
  city?: string
  postal_code?: string
  voivodeship?: string
  legal_form?: string | null
  tax_form?: string
  ryczalt_rate?: number | null
  accounting_records?: string | null
  pkd_main?: string | null
  ip_box?: boolean
  vat_payer?: boolean
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireCompanyAccess(__id, { write: true })
  if (__g.error) return __g.error
  // Dane firmy zmienia właściciel/administrator (uprawnienie „team”) albo księgowa firmy
  // (forma prawna i opodatkowanie ustala księgowa w „Moi klienci”).
  if (!__g.access.permissions.includes('team') && !isAccountantFor(__g.access)) {
    return apiError(403, 'no_permission')
  }
  try {
    const { id } = await params
    const companyId = id
    const body: UpdateCompanyRequest = await request.json()

    if (!companyId) {
      return NextResponse.json({ error: 'ID firmy jest wymagane' }, { status: 400 })
    }

    const supabase = createServiceRoleClient()

    // Sprawdź czy firma istnieje
    const { data: existingCompany, error: fetchError } = await supabase
      .from('companies')
      .select('id, name, nip, pkd_main, tax_form, accounting_records, ryczalt_rate, created_at')
      .eq('id', companyId)
      .single()

    if (fetchError || !existingCompany) {
      console.error('Company not found:', companyId, fetchError)
      return apiError(404, 'company_not_found')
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
    const tax = parseTaxFields({
      legalForm: body.legal_form,
      taxForm: body.tax_form,
      ryczaltRate: body.ryczalt_rate,
      accountingRecords: body.accounting_records,
      pkdMain: body.pkd_main,
      ipBox: body.ip_box,
    })
    if (tax.error) {
      return NextResponse.json({ error: tax.error }, { status: 400 })
    }
    Object.assign(updateData, tax.fields)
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
      console.error('Error updating company:', updateError)
      return NextResponse.json(
        { error: 'Błąd podczas aktualizacji firmy: ' + safeErrorText(updateError.message) },
        { status: safeErrorStatus(updateError.message) },
      )
    }

    // Zmienione PKD: kategorie faktur kosztowych dopasowane do branży (tylko gdy firma ma jeszcze ogólny, nieużywany zestaw)
    if ('pkd_main' in updateData && updateData.pkd_main !== existingCompany.pkd_main) {
      after(() => ensureIndustryCategories(companyId).catch(() => undefined))
    }

    return NextResponse.json({
      success: true,
      company: updatedCompany,
      message: `Dane firmy "${updatedCompany.name}" zostały zaktualizowane`,
    })
  } catch (error) {
    console.error('Error in update company API:', error)
    return NextResponse.json({ error: 'Wystąpił nieoczekiwany błąd' }, { status: 500 })
  }
}

// GET - pobierz dane konkretnej firmy
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: __id } = await params
  const __g = await requireCompanyAccess(__id)
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const companyId = id

    if (!companyId) {
      return NextResponse.json({ error: 'ID firmy jest wymagane' }, { status: 400 })
    }

    const supabase = createServiceRoleClient()

    const { data: company, error } = await supabase.from('companies').select('*').eq('id', companyId).single()

    if (error || !company) {
      console.error('Company not found:', error)
      return apiError(404, 'company_not_found')
    }

    // Adres skrzynki faktur (token) widzi tylko Właściciel, Administrator i księgowa (przegląd 15.12, D-L6)
    const roles = __g.access.roles ?? (__g.access.role ? [__g.access.role] : [])
    const seesToken =
      __g.access.isSuperAdmin ||
      roles.some(r => ['company_owner', 'company_admin', 'accountant', 'accountant_admin'].includes(r))
    if (!seesToken) delete (company as Record<string, unknown>).invoice_inbox_token
    return NextResponse.json({ success: true, company })
  } catch (error) {
    console.error('Error in get company API:', error)
    return NextResponse.json({ error: 'Wystąpił błąd' }, { status: 500 })
  }
}

// DELETE - usuń firmę z listy (miękko). Dane zostają w bazie do decyzji superadmina.
// Może to zrobić właściciel firmy albo superadmin. Body (opcjonalnie): { reason }
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: companyId } = await params
    if (!companyId) {
      return NextResponse.json({ error: 'ID firmy jest wymagane' }, { status: 400 })
    }

    const user = await getSessionUser()
    if (!user) {
      return apiError(401, 'login')
    }

    // Usunąć firmę (z panelu, dane zostają w bazie) może właściciel, administrator firmy lub superadmin
    let actorRole = 'super_admin'
    if (user.role !== 'super_admin') {
      const supabase = createServiceRoleClient()
      const { data: links } = await supabase.from('company_users').select('role, user_id').eq('company_id', companyId)
      const mine = (links ?? []).filter(l => l.user_id === user.id)
      const manager = mine.find(l => l.role === 'company_owner') ?? mine.find(l => l.role === 'company_admin')
      // Klient dodany przez biuro, w którym nie ma jeszcze nikogo poza tą księgową (np. pomyłka w NIP)
      const onlyMe = mine.some(l => l.role === 'accountant') && links!.every(l => l.user_id === user.id)
      if (!manager && !onlyMe) {
        return NextResponse.json(
          { error: 'Firmę może usunąć tylko właściciel lub administrator firmy' },
          { status: 403 },
        )
      }
      actorRole = manager?.role ?? 'accountant'
    }

    let reason: string | null = null
    try {
      const body = await request.json()
      reason = typeof body?.reason === 'string' ? body.reason.slice(0, 500) : null
    } catch {
      /* brak body */
    }

    const result = await softDeleteCompany(companyId, { id: user.id, name: user.name }, reason, actorRole)
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status ?? 500 })
    }

    return NextResponse.json({
      success: true,
      message: 'Firma została usunięta z listy. Dane przechowujemy, dopóki administrator nie zdecyduje inaczej.',
    })
  } catch (error) {
    console.error('[company] Error in delete company API:', error)
    return NextResponse.json({ error: 'Wystąpił błąd' }, { status: 500 })
  }
}
