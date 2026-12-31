import { TAX_ID_T, cleanUaTaxId, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { refreshCompanyPkd } from '@/lib/registry/pkd'
import { ensureIndustryCategories } from '@/lib/invoicing/categories'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel, requireSelf, strongestMembership } from '@/lib/auth/company-access'
import { logAccessEvent } from '@/lib/access-history'
import { normalizeTaxForm, parseTaxFields } from '@/lib/tax-forms'
import { recordTaxFormChange } from '@/lib/tax-form-years/server'
import { findCompanyByNip, reportNipAttempt, requestMeta } from '@/lib/join-request'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

interface CreateCompanyRequest {
  name: string
  nip: string
  regon?: string
  krs?: string
  address?: string
  city?: string
  postalCode?: string
  street?: string
  voivodeship?: string
  legalForm?: string
  taxForm?: string
  ryczaltRate?: number | null
  accountingRecords?: string | null
  pkdMain?: string | null
  ipBox?: boolean
  vatPayer?: boolean
  userId: string // ID użytkownika tworzącego firmę
  role?: string // Rola użytkownika w firmie (domyślnie company_owner)
  /** „Dodaj własną firmę” z Trybu księgowej: Właściciel i jednocześnie Księgowa tej firmy. */
  alsoAccountant?: boolean
  /** Klient biura („Dodaj firmę” w Trybie księgowej): osoba dostaje tylko rolę Księgowa, właścicielem jest klient. */
  asClient?: boolean
}

export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __s = await requireSelf(__b?.userId)
  if (__s.error) return __s.error
  try {
    const body: CreateCompanyRequest = await request.json()

    if (!body.name || !body.nip || !body.userId) {
      return NextResponse.json(
        {
          error: 'Nazwa firmy, NIP i ID użytkownika są wymagane',
        },
        { status: 400 },
      )
    }

    if (!isValidUaCompanyCode(body.nip)) return NextResponse.json({ error: TAX_ID_T.invalid }, { status: 400 })
    const cleanNip = cleanUaTaxId(body.nip)

    const tax = parseTaxFields({
      legalForm: body.legalForm ?? null,
      taxForm: body.taxForm ?? 'not_set',
      ryczaltRate: body.ryczaltRate ?? null,
      accountingRecords: body.accountingRecords ?? null,
      pkdMain: body.pkdMain ?? null,
      ipBox: body.ipBox === true,
    })
    if (tax.error) {
      return NextResponse.json({ error: tax.error }, { status: 400 })
    }
    const taxFields = tax.fields

    // Klienta dodaje tylko księgowa i tylko dla siebie
    const asClient = body.asClient === true
    if (asClient) {
      if (body.userId !== __s.user.id) return apiError(403, 'company_forbidden')
      const panel = await requireAccountantPanel()
      if (panel.error) return panel.error
    }

    const supabase = createServiceRoleClient()

    // Firma o tym NIP już istnieje: nie zakładamy drugiej i nie dajemy dostępu do jej danych.
    // Jeśli to nie Twoja firma, do właściciela idzie prośba o dołączenie (zgodę daje tylko on).
    const existingCompany = await findCompanyByNip(cleanNip)

    if (existingCompany && body.userId !== __s.user.id) {
      // superadmin działający w imieniu innej osoby: nie tworzymy prośby za nią
      return NextResponse.json(
        {
          error: `Firma "${existingCompany.name}" (NIP: ${cleanNip}) jest już w systemie.`,
          existingCompanyId: existingCompany.id,
        },
        { status: 409 },
      )
    }

    if (existingCompany) {
      const user = __s.user
      const { data: mine } = await createServiceRoleClient()
        .from('company_users')
        .select('id')
        .eq('company_id', existingCompany.id)
        .eq('user_id', user.id)
        .limit(1)
      if (mine && mine.length > 0) {
        return NextResponse.json(
          {
            error: `Masz już dostęp do firmy "${existingCompany.name}" (NIP: ${cleanNip}).`,
            existingCompanyId: existingCompany.id,
          },
          { status: 409 },
        )
      }
      // Bez dostępu do danych tej firmy. Prośbę o dołączenie osoba wysyła świadomie (przycisk w oknie).
      await reportNipAttempt({
        meta: requestMeta(request),
        company: existingCompany,
        nip: cleanNip,
        name: user.name,
        email: user.email,
        userId: user.id,
        source: 'add_company',
        joinRequested: false,
      }).catch(e => console.error('[company] nip attempt:', (e as Error).message))
      return NextResponse.json(
        {
          success: false,
          nipExists: true,
          nip: cleanNip,
          error: `Firma o NIP ${cleanNip} jest już zarejestrowana. Możesz wysłać administratorowi tej firmy prośbę o dołączenie.`,
        },
        { status: 409 },
      )
    }

    // Generuj unikalne ID dla firmy
    const companyId = `company-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

    // Utwórz firmę z wszystkimi polami
    const { data: newCompany, error: companyError } = await supabase
      .from('companies')
      .insert({
        id: companyId,
        name: body.name,
        nip: cleanNip,
        regon: body.regon || null,
        krs: body.krs || null,
        street: body.street || null,
        address: [body.street, body.city, body.postalCode].filter(Boolean).join(', ') || body.address || null,
        city: body.city || null,
        postal_code: body.postalCode || null,
        voivodeship: body.voivodeship || null,
        ...taxFields,
        vat_payer: body.vatPayer !== undefined ? body.vatPayer : true,
        status: 'active',
      })
      .select()
      .single()

    if (companyError) {
      console.error('Error creating company:', companyError)
      return NextResponse.json(
        {
          error: 'Błąd podczas tworzenia firmy: ' + safeErrorText(companyError.message),
        },
        { status: safeErrorStatus(companyError.message) },
      )
    }

    // Forma opodatkowania od roku założenia – początek historii „od roku”
    after(() =>
      recordTaxFormChange({
        companyId: newCompany.id as string,
        before: null,
        after: {
          tax_form: normalizeTaxForm(newCompany.tax_form),
          accounting_records: newCompany.accounting_records ?? null,
          ryczalt_rate: newCompany.ryczalt_rate != null ? Number(newCompany.ryczalt_rate) : null,
        },
        userId: __s.user.id,
      }),
    )
    // Wszystkie PKD z CEIDG / KRS (i główne PKD) – po wysłaniu odpowiedzi, żeby nie spowalniać zakładania firmy
    // Potem kategorie kosztów dopasowane do branży (wg PKD)
    after(() =>
      refreshCompanyPkd(newCompany.id)
        .catch(() => undefined)
        .then(() => ensureIndustryCategories(newCompany.id))
        .catch(() => undefined),
    )

    // Przypisz użytkownika do firmy jako właściciela (lub inną rolę)
    const companyUserId = `cu-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    const role = asClient ? 'accountant' : body.role || 'company_owner'

    const { error: assignError } = await supabase.from('company_users').insert({
      id: companyUserId,
      user_id: body.userId,
      company_id: companyId,
      role: role,
    })

    if (assignError) {
      console.error('Error assigning user to company:', assignError)
      // Usuń firmę jeśli nie udało się przypisać użytkownika
      await supabase.from('companies').delete().eq('id', companyId)
      return NextResponse.json(
        {
          error: 'Błąd podczas przypisywania użytkownika do firmy: ' + safeErrorText(assignError.message),
        },
        { status: safeErrorStatus(assignError.message) },
      )
    }

    if (asClient)
      await logAccessEvent({
        companyId,
        action: 'granted',
        actor: { id: __s.user.id, name: __s.user.name },
        target: { userId: __s.user.id, name: __s.user.name, email: __s.user.email },
        role: 'accountant',
        details: { source: 'office_add_client' },
      })

    // Własna firma księgowej: druga rola „Księgowa”, żeby firma była i w Trybie użytkownika, i w Trybie księgowej
    if (body.alsoAccountant === true && role === 'company_owner' && body.userId === __s.user.id) {
      const { error: accErr } = await supabase.from('company_users').insert({
        id: `cu-acc-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
        user_id: body.userId,
        company_id: companyId,
        role: 'accountant',
      })
      if (accErr) console.error('[company] self accountant role:', companyId, accErr.message)
    }

    // Automatycznie utwórz rekord ksef_integrations dla nowej firmy (scalone z ksef-handoff)
    // Dzięki temu od razu widać status "Nie skonfigurowano" zamiast błędu
    const { error: ksefError } = await supabase.from('ksef_integrations').insert({
      company_id: companyId,
      enabled: false,
      auth_method: null,
      connection_status: 'not_configured',
      can_receive_invoices: false,
      can_send_invoices: false,
    })

    if (ksefError) {
      // Nie blokujemy tworzenia firmy z powodu błędu KSeF
      console.error('[company] Could not create ksef_integrations record:', companyId, ksefError.message)
    }

    return NextResponse.json({
      success: true,
      company: newCompany,
      message: `Firma "${body.name}" została utworzona i przypisana do Twojego konta.`,
    })
  } catch (error) {
    console.error('Error in create company API:', error)
    return NextResponse.json(
      {
        error: 'Wystąpił nieoczekiwany błąd',
      },
      { status: 500 },
    )
  }
}

// GET - pobierz firmy użytkownika
export async function GET(request: NextRequest) {
  const __s = await requireSelf(new URL(request.url).searchParams.get('userId'))
  if (__s.error) return __s.error
  const searchParams = request.nextUrl.searchParams
  const userId = searchParams.get('userId')

  if (!userId) {
    return NextResponse.json({ error: 'userId jest wymagany' }, { status: 400 })
  }

  try {
    const supabase = createServiceRoleClient()

    const { data: userCompanies, error } = await supabase
      .from('company_users')
      .select(
        `
        role,
        companies (
          id,
          name,
          nip,
          regon,
          krs,
          address,
          street,
          city,
          postal_code,
          voivodeship,
          legal_form,
          tax_form,
          ryczalt_rate,
          accounting_records,
          pkd_main,
          ip_box,
          vat_payer,
          status,
          is_demo,
          demo_kind,
          deleted_at,
          created_at,
          updated_at
        )
      `,
      )
      .eq('user_id', userId)
      // Stała kolejność: pierwsza firma z listy otwiera się po zalogowaniu na nowym urządzeniu
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })

    if (error) {
      console.error('Error fetching user companies:', error)
      return NextResponse.json({ error: 'Błąd podczas pobierania firm' }, { status: 500 })
    }

    // Firmy usunięte przez właściciela nie pokazują się na liście (dane zostają w bazie)
    // Ta sama osoba może mieć w firmie dwie role (np. Właściciel i Księgowa): jedna pozycja z najmocniejszą rolą
    const liveRows = (userCompanies ?? []).filter(
      uc => uc.companies && !(uc.companies as { deleted_at?: string | null }).deleted_at,
    )
    const byCompany = new Map<string, typeof liveRows>()
    for (const uc of liveRows) {
      const id = (uc.companies as unknown as { id: string }).id
      byCompany.set(id, [...(byCompany.get(id) ?? []), uc])
    }
    const companies = [...byCompany.values()]
      .map(rows => strongestMembership(rows)!)
      .map(uc => ({
        ...uc.companies,
        role: uc.role,
      }))

    // Superadmin (rola z bazy, nie e-mail) widzi na swojej liście wszystkie nieusunięte firmy platformy.
    // Firmy, w których nie ma własnego wpisu, oznaczamy superadmin_access, żeby panel pokazał
    // „Tryb superadmina”. Rola company_owner daje mu w panelu pełną edycję; serwer i tak przepuszcza
    // superadmina w requireCompanyAccess / hasCompanyAccess. Inne role nic tu nie zyskują.
    if (__s.user.role === 'super_admin' && userId === __s.user.id) {
      const { data: all, error: allError } = await allRows(
        supabase
          .from('companies')
          .select(
            'id, name, nip, regon, krs, address, street, city, postal_code, voivodeship, tax_form, vat_payer, status, created_at, updated_at',
          )
          .is('deleted_at', null)
          .eq('is_demo', false) // firmy demo z „Wypróbuj demo” nie zaśmiecają listy superadmina
          .order('name', { ascending: true }),
      )
      if (allError) {
        console.error('Error fetching all companies for superadmin:', allError)
        return NextResponse.json({ error: 'Błąd podczas pobierania firm' }, { status: 500 })
      }
      const own = new Map(companies.map(c => [(c as unknown as { id: string }).id, c]))
      // Własny wiersz (np. tylko „Księgowa” z „Zostań księgową tej firmy”) nie odbiera superadminowi pełnego panelu
      const merged = (all ?? []).map(c => {
        const mine = own.get(c.id)
        return mine ? { ...mine, role: 'company_owner' } : { ...c, role: 'company_owner', superadmin_access: true }
      })
      return NextResponse.json({ success: true, companies: merged }, { headers: { 'Cache-Control': 'no-store' } })
    }

    return NextResponse.json({ success: true, companies })
  } catch (error) {
    console.error('Error:', error)
    return NextResponse.json({ error: 'Wystąpił błąd' }, { status: 500 })
  }
}
