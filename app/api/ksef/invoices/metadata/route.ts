import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { KsefRateLimitError } from '@/lib/ksef/metadata'
import { NO_PERMISSION_MESSAGE } from '@/lib/ksef/sync-company'
import type { KsefInvoiceMetadataRequest, KsefInvoiceMetadataResponse } from '@/lib/types'
import { openKsefTokens, sealKsefTokens } from '@/lib/ksef/token-at-rest'
import { safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    const supabase = createServiceRoleClient()

    const user = await getRequestUser(supabase)
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body: KsefInvoiceMetadataRequest = await request.json()
    const { dateFrom, dateTo, subjectType = 'Both', page = 1, pageSize = 10000, companyId: reqCompanyId } = body

    // Validate date range max 3 months
    if (dateFrom && dateTo) {
      const diffDays = (new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86400000
      if (diffDays > 92) {
        return NextResponse.json({
          error: 'KSeF przyjmuje okres najwyżej 3 miesięcy. Dłuższy okres pobierz przyciskiem „Pobierz wszystko (zakres dat)”.',
        }, { status: 400 })
      }
    }

    // Get companyId
    let companyId = reqCompanyId
    if (!companyId) {
      const { data: cu } = await supabase
        .from('company_users')
        .select('company_id')
        .eq('user_id', user.id)
        .limit(1)
      if (!cu?.length) return NextResponse.json({ error: 'Brak firmy' }, { status: 403 })
      companyId = cu[0].company_id
    }

    if (!companyId || !(await hasCompanyAccess(user.id, companyId, user.role, 'ksef'))) {
      return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
    }

    // Get company NIP
    const serviceSupabase = createServiceRoleClient()
    const { data: company } = await serviceSupabase
      .from('companies')
      .select('nip')
      .eq('id', companyId)
      .single()

    console.log('[KSeF] metadata: NIP:', company?.nip, 'company_id:', companyId)
    if (!company?.nip) {
      return NextResponse.json({ 
        error: 'Firma nie ma NIP — uzupełnij dane firmy' 
      }, { status: 400 })
    }

    // Get saved tokens
    const { data: storedIntegration } = await serviceSupabase
      .from('ksef_integrations')
      .select('access_token, refresh_token, token_valid_until, connection_status')
      .eq('company_id', companyId)
      .maybeSingle()
    const integration = openKsefTokens(storedIntegration)

    if (!integration) {
      return NextResponse.json({
        error: 'KSeF nie jest skonfigurowany dla tej firmy. Kliknij „Sprawdź połączenie” na stronie Integracja KSeF.',
      }, { status: 409 })
    }

    if (integration.connection_status !== 'connected') {
      return NextResponse.json({
        error: integration.connection_status === 'no_permission'
          ? NO_PERMISSION_MESSAGE
          : 'Brak aktywnego połączenia z KSeF. Kliknij „Sprawdź połączenie” na stronie Integracja KSeF.',
        noPermission: integration.connection_status === 'no_permission',
      }, { status: 409 })
    }

    // Create KsefClient with saved tokens — it auto-refreshes when expired
    const client = createKsefClient({
      companyId,
      nip: company.nip,
      environment: 'production',
      authMethod: 'certificate',
      canReceiveInvoices: true,
      canSendInvoices: true,
    })

    if (integration.access_token) {
      client.setTokens(
        integration.access_token,
        integration.refresh_token ?? '',
        integration.token_valid_until ?? new Date(Date.now() + 900000).toISOString()
      )
    }

    // If token expired or missing — do full XAdES auth
    if (!client.isTokenValid()) {
      console.log('[KSeF] metadata: token expired, doing full XAdES auth')
      try {
        const tokens = await client.authenticateXades(company.nip)
        // Save fresh tokens
        await serviceSupabase
          .from('ksef_integrations')
          .update(
            sealKsefTokens({
              access_token: tokens.accessToken,
              refresh_token: tokens.refreshToken,
              token_valid_until: tokens.validUntil,
            }),
          )
          .eq('company_id', companyId)
      } catch (authErr: any) {
        const noPerm = authErr?.noPermissions || authErr?.statusCode === 415
        return NextResponse.json({
          error: noPerm
            ? NO_PERMISSION_MESSAGE
            : `Nie udało się zalogować do KSeF: ${authErr.message}. Kliknij „Sprawdź połączenie” na stronie Integracja KSeF.`,
          noPermission: !!noPerm,
        }, { status: noPerm ? 403 : 502 })
      }
    }

    // Fetch invoices from KSeF
    const subjectTypes = subjectType === 'Both'
      ? ['Subject1', 'Subject2']
      : [subjectType]

    const results = await client.fetchInvoiceMetadata(company.nip, {
      dateFrom: dateFrom ?? undefined,
      dateTo: dateTo ?? undefined,
      subjectTypes: subjectTypes as any,
    })

    // Save updated tokens back to DB
    await serviceSupabase
      .from('ksef_integrations')
      .update(
        sealKsefTokens({
          access_token: client.getStoredAccessToken() ?? integration.access_token,
          refresh_token: client.getStoredRefreshToken() ?? integration.refresh_token,
          last_sync_at: new Date().toISOString(),
          connection_status: 'connected',
          last_error: null,
        }),
      )
      .eq('company_id', companyId)

    const partialErrors = results
      .filter((r: any) => r.error)
      .map((r: any) => `${r.subjectType}: ${r.error?.message ?? r.error}`)
    if (partialErrors.length > 0) {
      console.warn('[KSeF] metadata: partial errors:', partialErrors)
    }

    // Flatten all invoices
    const allInvoices = results.flatMap(r =>
      (r.invoices ?? []).map((inv: any) => ({
        ksefNumber: inv.ksefNumber,
        invoiceNumber: inv.invoiceNumber,
        issueDate: inv.issueDate,
        invoicingDate: inv.invoicingDate,
        sellerNip: inv.seller?.nip,
        sellerName: inv.seller?.name,
        buyerNip: inv.buyer?.identifier?.value,
        buyerName: inv.buyer?.name,
        netAmount: inv.netAmount,
        vatAmount: inv.vatAmount,
        grossAmount: inv.grossAmount,
        currency: inv.currency,
        invoiceType: inv.invoiceType,
        subject_type: r.subjectType as 'Subject1' | 'Subject2',
        isAlreadyImported: false,
      }))
    )

    // Check which are already imported
    if (allInvoices.length > 0) {
      const { data: imported } = await serviceSupabase
        .from('ksef_imported_invoices')
        .select('ksef_number')
        .eq('company_id', companyId)
        .in('ksef_number', allInvoices.map(i => i.ksefNumber))
      const importedSet = new Set(imported?.map(i => i.ksef_number) ?? [])
      allInvoices.forEach(inv => { inv.isAlreadyImported = importedSet.has(inv.ksefNumber) })
    }

    console.log('[KSeF] metadata: got', allInvoices.length, 'invoices for', company.nip)

    const start = (page - 1) * pageSize
    const response: KsefInvoiceMetadataResponse = {
      invoices: allInvoices.slice(start, start + pageSize),
      totalCount: allInvoices.length,
      pageCount: Math.ceil(allInvoices.length / pageSize),
      currentPage: page,
      pageSize,
    }

    return NextResponse.json(response)

  } catch (err: any) {
    console.error('[KSeF] metadata error:', err.message)
    if (err?.noPermissions || err?.statusCode === 415) {
      return NextResponse.json({ error: NO_PERMISSION_MESSAGE, noPermission: true }, { status: 403 })
    }
    if (err instanceof KsefRateLimitError) {
      return NextResponse.json({ error: safeErrorText(err?.message), retryAfter: err.retryAfter }, { status: 429 })
    }
    const detail = err.response?.data?.exception?.exceptionDetailList?.[0]
    if (detail) {
      return NextResponse.json({ error: detail.exceptionDescription }, { status: 502 })
    }
    return NextResponse.json({ error: safeErrorText(err?.message) }, { status: 500 })
  }
}
