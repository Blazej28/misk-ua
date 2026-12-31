import { apiError } from '@/lib/http/api-errors'
import { isTeamAdminRole } from '@/lib/team'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireSelf, requireSuperAdminUser, requireUser } from '@/lib/auth/company-access'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { safeErrorStatus } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

// GET - pobierz księgowe użytkownika lub klientów księgowej
export async function GET(request: NextRequest) {
  {
    const __sp = new URL(request.url).searchParams
    if (__sp.get('unassigned') === 'true') {
      const __s = await requireSuperAdminUser()
      if (__s.error) return __s.error
    } else {
      const __s = await requireSelf(__sp.get('accountantId') || __sp.get('userId'))
      if (__s.error) return __s.error
    }
  }
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const userId = searchParams.get('userId')
  const accountantId = searchParams.get('accountantId')
  const unassigned = searchParams.get('unassigned')

  // Pobierz klientów dla księgowej
  if (accountantId) {
    try {
      // Najpierw pobierz kody referral tej księgowej
      const { data: codes, error: codesError } = await supabase
        .from('accountant_referral_codes')
        .select('code')
        .eq('accountant_user_id', accountantId)

      if (codesError) {
        console.error('[my-link] Error fetching codes:', codesError)
        return NextResponse.json({ success: true, clients: [] })
      }

      if (!codes || codes.length === 0) {
        return NextResponse.json({ success: true, clients: [] })
      }

      const codeValues = codes.map(c => c.code)

      // Pobierz użytkowników którzy użyli tych kodów
      const { data: clients, error } = await supabase
        .from('users')
        .select('id, name, email, phone, role, referred_by_code, created_at')
        .in('referred_by_code', codeValues)
        .order('created_at', { ascending: false })

      if (error) {
        console.error('[my-link] Error fetching clients:', error)
        return NextResponse.json({ success: false, error: 'Failed to fetch clients' }, { status: 500 })
      }

      return NextResponse.json({ success: true, clients: clients || [] })
    } catch (error) {
      console.error('[my-link] Error in GET /api/user-accountants (accountantId):', error)
      return apiError(500, 'server')
    }
  }

  // Pobierz nieprzypisane firmy - firmy bez księgowej w company_users
  if (unassigned === 'true') {
    try {
      // Krok 1: Pobierz company_id firm, które mają księgową
      const { data: assignedRows, error: assignedError } = await allRows(
        supabase.from('company_users').select('company_id').eq('role', 'accountant'),
      )

      if (assignedError) {
        console.error('[my-link] Error fetching assigned companies:', assignedError)
      }

      const assignedCompanyIds = [...new Set((assignedRows || []).map(r => r.company_id))]

      // Krok 2: Pobierz aktywne firmy, które nie mają księgowej
      let query = supabase
        .from('companies')
        .select('id, name, nip, status, created_at')
        .eq('status', 'active')
        .order('created_at', { ascending: false })

      // Filtruj firmy z przypisaną księgową
      if (assignedCompanyIds.length > 0) {
        query = query.not('id', 'in', `(${assignedCompanyIds.join(',')})`)
      }

      const { data: companies, error } = await allRows(query)

      if (error) {
        console.error('[my-link] Error fetching unassigned companies:', error)
        return NextResponse.json({ success: true, companies: [] })
      }

      // Krok 3: Pobierz właścicieli firm (opcjonalnie)
      const companiesWithOwner = await Promise.all(
        (companies || []).map(async company => {
          // Spróbuj znaleźć właściciela lub admina firmy
          const { data: owners } = await supabase
            .from('company_users')
            .select('user_id, role, users!company_users_user_id_fkey!inner(name, email)')
            .eq('company_id', company.id)
            .in('role', ['company_owner', 'company_admin'])
            .limit(1)

          const owner = owners?.[0]
          const userData = owner?.users as { name?: string; email?: string } | undefined

          return {
            ...company,
            owner_name: userData?.name || 'Brak danych',
            owner_email: userData?.email || '',
          }
        }),
      )

      return NextResponse.json({ success: true, companies: companiesWithOwner })
    } catch (error) {
      console.error('[my-link] Error in GET /api/user-accountants (unassigned):', error)
      return apiError(500, 'server')
    }
  }

  if (!userId) {
    return NextResponse.json({ success: false, error: 'userId or accountantId is required' }, { status: 400 })
  }

  try {
    const { data: accountants, error } = await supabase
      .from('user_accountants')
      .select(
        `
        id,
        is_primary,
        is_locked,
        created_at,
        accountant:users!accountant_user_id (
          id,
          name,
          email,
          phone
        )
      `,
      )
      .eq('user_id', userId)
      .order('is_primary', { ascending: false })
      .order('created_at', { ascending: true })

    if (error) {
      console.error('[my-link] Error fetching user accountants:', error)
      return NextResponse.json({ success: false, error: 'Failed to fetch accountants' }, { status: 500 })
    }

    return NextResponse.json({ success: true, accountants })
  } catch (error) {
    console.error('[my-link] Error in GET /api/user-accountants:', error)
    return apiError(500, 'server')
  }
}

// POST - dodaj księgową do użytkownika lub przypisz księgową do firmy
export async function POST(request: NextRequest) {
  let me: { id: string; name: string } | null = null
  {
    const __b = await request
      .clone()
      .json()
      .catch(() => ({}))
    if (__b?.action === 'assign_accountant_to_company') {
      // Przypisanie księgowej do firmy = dostęp do danych firmy: tylko osoba zarządzająca zespołem tej firmy albo superadmin
      const __g = await requireCompanyAccess(__b?.companyId, { permission: 'team', write: true })
      if (__g.error) return __g.error
      me = __g.access.user
      // Tylko Właściciel/Administrator (nie np. Kadry z prawem „team” dopisująca sobie rolę księgowej) – D-M5
      if (!__g.access.isSuperAdmin && !isTeamAdminRole(__g.access.role))
        return NextResponse.json(
          { success: false, error: 'Księgową przypisuje właściciel albo administrator firmy' },
          { status: 403 },
        )
      // „Przypisz do mnie”: tylko własne konto (bez tego osoba z prawem „team” dopisywała dowolne konto
      // jako księgową, z pominięciem zaproszenia i Dostępów firmy). Superadmin bez ograniczeń.
      if (!__g.access.isSuperAdmin && __b?.accountantUserId !== __g.access.user.id) {
        return NextResponse.json(
          { success: false, error: 'Бухгалтерку запрошують у розділі Компанія → Доступи компанії → «Запросити особу»' },
          { status: 403 },
        )
      }
    } else {
      const __s = await requireSelf(__b?.userId)
      if (__s.error) return __s.error
      // Powiązanie z księgową tylko z jej kodu polecającego (link „Mój link”), nie z dowolnego id konta (D-M4)
      if (__s.user.role !== 'super_admin') {
        const { data: code } = __b?.referralCodeId
          ? await createServiceRoleClient()
              .from('accountant_referral_codes')
              .select('id')
              .eq('id', String(__b.referralCodeId))
              .eq('accountant_user_id', String(__b?.accountantUserId ?? ''))
              .maybeSingle()
          : { data: null }
        if (!code)
          return NextResponse.json(
            { success: false, error: 'Księgową dodaje się z jej linku polecającego albo przez zaproszenie' },
            { status: 403 },
          )
      }
    }
  }
  const supabase = createServiceRoleClient()

  try {
    const body = await request.json()

    // Nowa akcja: przypisanie księgowej do firmy
    if (body.action === 'assign_accountant_to_company') {
      const { companyId, accountantUserId } = body

      if (!companyId || !accountantUserId) {
        return NextResponse.json(
          { success: false, error: 'companyId and accountantUserId are required' },
          { status: 400 },
        )
      }

      // Sprawdź czy taki wpis już istnieje
      const { data: existing } = await supabase
        .from('company_users')
        .select('id')
        .eq('user_id', accountantUserId)
        .eq('company_id', companyId)
        .eq('role', 'accountant')
        .single()

      if (existing) {
        return NextResponse.json({
          success: true,
          message: 'Księgowa jest już przypisana do tej firmy',
        })
      }

      // Utwórz nowy wpis w company_users
      const { data: companyUser, error } = await supabase
        .from('company_users')
        .insert({
          user_id: accountantUserId,
          company_id: companyId,
          role: 'accountant',
          receives_whatsapp_notifications: true,
          receives_panel_notifications: true,
          is_primary_contact: false,
        })
        .select()
        .single()

      if (error) {
        console.error('[my-link] Error assigning accountant to company:', error)
        return NextResponse.json(
          { success: false, error: 'Nie udało się przypisać księgowej do firmy' },
          { status: 500 },
        )
      }

      await logAccessEvent({
        companyId,
        action: 'granted',
        actor: me ? { id: me.id, name: me.name } : null,
        target: await personOf(accountantUserId),
        role: 'accountant',
        details: { source: 'assign_to_me' },
      })
      return NextResponse.json({
        success: true,
        companyUser,
        message: 'Firma została przypisana do Ciebie',
      })
    }

    // Standardowa logika: dodaj księgową do użytkownika (rejestracja przez link)
    const { userId, accountantUserId, referralCodeId, isPrimary, isLocked } = body

    if (!userId || !accountantUserId) {
      return NextResponse.json({ success: false, error: 'userId and accountantUserId are required' }, { status: 400 })
    }

    // Sprawdź czy powiązanie już istnieje
    const { data: existing } = await supabase
      .from('user_accountants')
      .select('id')
      .eq('user_id', userId)
      .eq('accountant_user_id', accountantUserId)
      .single()

    if (existing) {
      return NextResponse.json(
        { success: false, error: 'This accountant is already assigned to this user' },
        { status: 409 },
      )
    }

    // Utwórz powiązanie
    const { data: userAccountant, error } = await supabase
      .from('user_accountants')
      .insert({
        user_id: userId,
        accountant_user_id: accountantUserId,
        referral_code_id: referralCodeId || null,
        is_primary: isPrimary ?? false,
        is_locked: isLocked ?? false,
      })
      .select()
      .single()

    if (error) {
      console.error('[my-link] Error creating user-accountant relation:', error)
      return NextResponse.json({ success: false, error: 'Failed to assign accountant' }, { status: 500 })
    }

    // Jeśli był użyty kod referral, zwiększ licznik użyć
    if (referralCodeId) {
      await supabase.rpc('increment_referral_uses', { code_id: referralCodeId })
    }

    return NextResponse.json({ success: true, userAccountant })
  } catch (error) {
    console.error('[my-link] Error in POST /api/user-accountants:', error)
    return apiError(500, 'server')
  }
}

// DELETE - usuń księgową (tylko niezablokowane)
export async function DELETE(request: NextRequest) {
  {
    const __u = await requireUser()
    if (__u.error) return __u.error
    const __id = new URL(request.url).searchParams.get('id')
    if (__u.user.role !== 'super_admin' && __id) {
      const { data: __rel } = await createServiceRoleClient()
        .from('user_accountants')
        .select('user_id, accountant_user_id')
        .eq('id', __id)
        .maybeSingle()
      if (__rel && __rel.user_id !== __u.user.id && __rel.accountant_user_id !== __u.user.id) {
        return apiError(403, 'forbidden')
      }
    }
  }
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')

  if (!id) {
    return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 })
  }

  try {
    // Sprawdź czy powiązanie jest zablokowane
    const { data: relation } = await supabase.from('user_accountants').select('is_locked').eq('id', id).single()

    if (relation?.is_locked) {
      return NextResponse.json(
        { success: false, error: 'Cannot remove primary accountant assigned via referral link' },
        { status: 403 },
      )
    }

    const { error } = await supabase.from('user_accountants').delete().eq('id', id)

    if (error) {
      console.error('[my-link] Error deleting user-accountant relation:', error)
      return NextResponse.json(
        { success: false, error: 'Nie udało się usunąć księgowej' },
        { status: safeErrorStatus(error.message) },
      )
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[my-link] Error in DELETE /api/user-accountants:', error)
    return apiError(500, 'server')
  }
}
