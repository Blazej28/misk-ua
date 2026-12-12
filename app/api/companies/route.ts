import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSelf, strongestMembership } from '@/lib/auth/company-access'
import { findCompanyByNip, reportNipAttempt, requestMeta } from '@/lib/join-request'
import { safeErrorText } from '@/lib/security/safe-error'

// GET /api/companies - pobierz firmy użytkownika
export async function GET(request: NextRequest) {
  const __s = await requireSelf(new URL(request.url).searchParams.get('userId'))
  if (__s.error) return __s.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId')

  if (!userId) {
    return NextResponse.json(
      { success: false, error: 'userId is required' },
      { status: 400 }
    )
  }

  try {
    // Pobierz firmy przez company_users
    const { data: companyUsers, error: cuError } = await supabase
      .from('company_users')
      .select(`
        company_id,
        role,
        companies (
          id,
          name,
          nip,
          regon,
          krs,
          address,
          city,
          postal_code,
          street,
          voivodeship,
          legal_form,
          tax_form,
          ryczalt_rate,
          accounting_records,
          pkd_main,
          ip_box,
          vat_payer,
          status,
          deleted_at,
          created_at,
          updated_at
        )
      `)
      .eq('user_id', userId)

    if (cuError) {
      console.error('[v0] Error fetching company_users:', cuError)
      return NextResponse.json(
        { success: false, error: safeErrorText(cuError?.message) },
        { status: 500 }
      )
    }

    if (!companyUsers || companyUsers.length === 0) {
      return NextResponse.json({ success: true, companies: [] })
    }

    // Mapuj wyniki
    // Ta sama osoba może mieć w firmie dwie role (np. Właściciel i Księgowa): jedna karta z najmocniejszą rolą
    const liveRows = companyUsers.filter(cu => cu.companies && !(cu.companies as { deleted_at?: string | null }).deleted_at)
    const byCompany = new Map<string, typeof liveRows>()
    for (const cu of liveRows) byCompany.set(cu.company_id, [...(byCompany.get(cu.company_id) ?? []), cu])
    const companies = [...byCompany.values()]
      .map(rows => strongestMembership(rows)!)
      .map(cu => {
        const company = cu.companies as any
        return {
          id: company.id,
          name: company.name,
          nip: company.nip || '',
          regon: company.regon,
          krs: company.krs,
          address: company.address,
          city: company.city,
          postal_code: company.postal_code,
          street: company.street,
          voivodeship: company.voivodeship,
          legal_form: company.legal_form ?? null,
          tax_form: company.tax_form || 'not_set',
          ryczalt_rate: company.ryczalt_rate ?? null,
          accounting_records: company.accounting_records ?? null,
          pkd_main: company.pkd_main ?? null,
          ip_box: company.ip_box === true,
          vat_payer: company.vat_payer ?? true,
          status: company.status || 'active',
          created_at: company.created_at,
          updated_at: company.updated_at,
          user_role: cu.role,
        }
      })

    return NextResponse.json({ success: true, companies })
  } catch (error) {
    console.error('[v0] Error in GET /api/companies:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// POST /api/companies - dodaj nową firmę
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __s = await requireSelf(__b?.userId)
  if (__s.error) return __s.error
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()
    const {
      name,
      nip,
      regon,
      krs,
      address,
      street,
      city,
      postalCode,
      voivodeship,
      taxForm,
      vatPayer,
      userId,
      role,
      accountantId,
    } = body

    if (!name || !nip) {
      return NextResponse.json(
        { success: false, error: 'Nazwa i NIP są wymagane' },
        { status: 400 }
      )
    }

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'userId jest wymagany' },
        { status: 400 }
      )
    }

    // Firma o tym NIP już istnieje: bez dostępu do jej danych, tylko prośba do właściciela
    const existingCompany = await findCompanyByNip(String(nip))

    if (existingCompany) {
      if (userId !== __s.user.id) {
        return NextResponse.json({ success: false, error: `Firma o NIP ${nip} jest już w systemie` }, { status: 409 })
      }
      const { data: mine } = await supabase
        .from('company_users')
        .select('id')
        .eq('company_id', existingCompany.id)
        .eq('user_id', __s.user.id)
        .limit(1)
      if (mine && mine.length > 0) {
        return NextResponse.json({ success: false, error: 'Masz już dostęp do tej firmy' }, { status: 409 })
      }
      await reportNipAttempt({ meta: requestMeta(request),
        company: existingCompany, nip: String(nip).replace(/\D/g, ''), name: __s.user.name, email: __s.user.email,
        userId: __s.user.id, source: 'add_company', joinRequested: false,
      }).catch(() => undefined)
      return NextResponse.json(
        {
          success: false,
          nipExists: true,
          error: 'Firma o tym NIP jest już zarejestrowana. Możesz wysłać administratorowi tej firmy prośbę o dołączenie (/join).',
        },
        { status: 409 },
      )
    }

    const companyId = `company-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`

    // Utwórz firmę
    const { data: newCompany, error: companyError } = await supabase
      .from('companies')
      .insert({
        id: companyId,
        name,
        nip: nip.replace(/[-\s]/g, ''),
        regon: regon || null,
        krs: krs || null,
        address: address || street || null,
        city: city || null,
        postal_code: postalCode || null,
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (companyError) {
      console.error('[v0] Error creating company:', companyError)
      return NextResponse.json(
        { success: false, error: safeErrorText(companyError?.message) },
        { status: 500 }
      )
    }

    // Dodaj użytkownika do company_users (właściciel lub inna rola)
    const ownerCuId = `cu-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
    const { error: ownerError } = await supabase
      .from('company_users')
      .insert({
        id: ownerCuId,
        company_id: companyId,
        user_id: userId,
        role: role || 'owner',
      })

    if (ownerError) {
      console.error('[v0] Error adding user to company:', ownerError)
    } else {
      console.log('[v0] Added user', userId, 'to company', companyId, 'with role', role || 'owner')
    }

    // Dodaj księgową jeśli podano
    if (accountantId) {
      const accCuId = `cu-acc-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
      const { error: accError } = await supabase
        .from('company_users')
        .insert({
          id: accCuId,
          company_id: companyId,
          user_id: accountantId,
          role: 'accountant',
        })

      if (accError) {
        console.error('[v0] Error adding accountant to company:', accError)
      } else {
        console.log('[v0] Added accountant', accountantId, 'to company', companyId)
      }
    }

    console.log('[v0] Company created:', companyId, name)

    return NextResponse.json({
      success: true,
      company: {
        id: newCompany.id,
        name: newCompany.name,
        nip: newCompany.nip,
        status: newCompany.status,
      },
      message: 'Firma została dodana i jest dostępna w systemie',
    })
  } catch (error) {
    console.error('[v0] Error in POST /api/companies:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
