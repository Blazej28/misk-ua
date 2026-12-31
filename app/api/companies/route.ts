import { TAX_ID_T, cleanUaTaxId, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { apiError } from '@/lib/http/api-errors'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSelf, strongestMembership } from '@/lib/auth/company-access'
import { findCompanyByNip, reportNipAttempt, requestMeta } from '@/lib/join-request'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

// GET /api/companies - pobierz firmy użytkownika
export async function GET(request: NextRequest) {
  const __s = await requireSelf(new URL(request.url).searchParams.get('userId'))
  if (__s.error) return __s.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId')

  if (!userId) {
    return NextResponse.json({ success: false, error: 'userId is required' }, { status: 400 })
  }

  try {
    // Pobierz firmy przez company_users
    const { data: companyUsers, error: cuError } = await allRows(
      supabase
        .from('company_users')
        .select(
          `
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
      `,
        )
        .eq('user_id', userId),
    )

    if (cuError) {
      console.error('Error fetching company_users:', cuError)
      return NextResponse.json(
        { success: false, error: safeErrorText(cuError?.message) },
        { status: safeErrorStatus(cuError?.message) },
      )
    }

    if (!companyUsers || companyUsers.length === 0) {
      return NextResponse.json({ success: true, companies: [] })
    }

    // Mapuj wyniki
    // Ta sama osoba może mieć w firmie dwie role (np. Właściciel i Księgowa): jedna karta z najmocniejszą rolą
    const liveRows = companyUsers.filter(
      cu => cu.companies && !(cu.companies as { deleted_at?: string | null }).deleted_at,
    )
    const byCompany = new Map<string, typeof liveRows>()
    for (const cu of liveRows) byCompany.set(cu.company_id, [...(byCompany.get(cu.company_id) ?? []), cu])
    // Firmy, w których ta osoba jest tylko Księgową: czy klient ma już konto właściciela w MiSK
    const served = [...byCompany]
      .filter(([, rows]) => rows.every(r => r.role.startsWith('accountant')))
      .map(([id]) => id)
    const { data: people, error: peopleError } = await rowsIn(served, part =>
      supabase.from('company_users').select('company_id, user_id, role').in('company_id', part),
    )
    // Błąd: bez znaczka „Bez właściciela” (nie zgadujemy), lista firm dalej działa
    const owned = new Set((people ?? []).filter(p => p.role === 'company_owner').map(p => p.company_id))
    const others = new Set((people ?? []).filter(p => p.user_id !== userId).map(p => p.company_id))
    const noOwner = new Set(peopleError ? [] : served.filter(id => !owned.has(id)))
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
          no_owner: noOwner.has(cu.company_id),
          // Klienta dodanego przez pomyłkę usuwa jedyna osoba w tej firmie (jak w DELETE /api/company/[id])
          can_delete: noOwner.has(cu.company_id) && !others.has(cu.company_id),
        }
      })

    return NextResponse.json({ success: true, companies })
  } catch (error) {
    console.error('Error in GET /api/companies:', error)
    return apiError(500, 'server')
  }
}

// POST /api/companies - dodaj nową firmę
export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __s = await requireSelf(__b?.userId)
  if (__s.error) return __s.error
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()
    const { name, nip, regon, krs, address, street, city, postalCode, voivodeship, taxForm, vatPayer, userId } = body
    // Rola w nowej firmie i dopisanie księgowej tylko przez superadmina; inni zakładają firmę jako właściciel,
    // a księgową zapraszają w Dostępach firmy (D-M3, przegląd 15.12: dopisanie cudzego konta bez jego zgody)
    const isSuper = __s.user.role === 'super_admin'
    // Tylko role z CHECK company_users_role_check; dawne 'owner' nie istniało w bazie i wpis właściciela
    // po cichu się nie zapisywał – zostawała firma bez nikogo (TEN1-COMP)
    const ROLES = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']
    const role: string = isSuper && ROLES.includes(body.role) ? body.role : 'company_owner'
    const accountantId = isSuper ? body.accountantId : undefined

    if (!name || !nip) {
      return NextResponse.json({ success: false, error: 'Nazwa i NIP są wymagane' }, { status: 400 })
    }

    if (!isValidUaCompanyCode(String(nip)))
      return NextResponse.json({ success: false, error: TAX_ID_T.invalid }, { status: 400 })

    if (!userId) {
      return NextResponse.json({ success: false, error: 'userId jest wymagany' }, { status: 400 })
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
      await reportNipAttempt({
        meta: requestMeta(request),
        company: existingCompany,
        nip: String(nip).replace(/\D/g, ''),
        name: __s.user.name,
        email: __s.user.email,
        userId: __s.user.id,
        source: 'add_company',
        joinRequested: false,
      }).catch(() => undefined)
      return NextResponse.json(
        {
          success: false,
          nipExists: true,
          error:
            'Firma o tym NIP jest już zarejestrowana. Możesz wysłać administratorowi tej firmy prośbę o dołączenie (/join).',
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
        nip: String(nip).replace(/\D/g, ''),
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
      console.error('Error creating company:', companyError)
      return NextResponse.json(
        { success: false, error: safeErrorText(companyError?.message) },
        { status: safeErrorStatus(companyError?.message) },
      )
    }

    // Dodaj użytkownika do company_users (właściciel lub inna rola)
    const ownerCuId = `cu-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
    const { error: ownerError } = await supabase.from('company_users').insert({
      id: ownerCuId,
      company_id: companyId,
      user_id: userId,
      role,
    })

    if (ownerError) {
      console.error('Error adding user to company:', ownerError)
      // Firma bez właściciela byłaby niedostępna dla nikogo: odkładamy ją do „Usunięte firmy” (DELETE blokuje baza)
      await supabase
        .from('companies')
        .update({
          deleted_at: new Date().toISOString(),
          deleted_reason: 'Nie udało się dodać właściciela przy zakładaniu',
        })
        .eq('id', companyId)
      return NextResponse.json(
        { success: false, error: 'Nie udało się dodać Cię do nowej firmy. Spróbuj ponownie.' },
        { status: 500 },
      )
    }

    // Dodaj księgową jeśli podano
    if (accountantId) {
      const accCuId = `cu-acc-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
      const { error: accError } = await supabase.from('company_users').insert({
        id: accCuId,
        company_id: companyId,
        user_id: accountantId,
        role: 'accountant',
      })

      if (accError) {
        console.error('Error adding accountant to company:', accError)
      }
    }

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
    console.error('Error in POST /api/companies:', error)
    return apiError(500, 'server')
  }
}
