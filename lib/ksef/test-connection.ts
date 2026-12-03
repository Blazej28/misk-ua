import { KSEF_ENTITY_TARGET, KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import { KSEF_GRANT_PESEL, KSEF_GRANT_WHO } from '@/lib/ksef/grant-target-server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient, ksefCredentials } from '@/lib/ksef/ksef-client'

/**
 * Sprawdzenie połączenia z KSeF naszym certyfikatem (pełne logowanie XAdES) i zapis wyniku
 * w ksef_integrations. Używa go „Testuj połączenie” w kreatorze i okno „Połącz z KSeF”
 * po nadaniu uprawnień.
 */
export async function testKsefConnection(company_id: string): Promise<{ status?: number; body: Record<string, any> }> {
  const supabase = createServiceRoleClient()

  // Get company NIP
  const { data: company } = await supabase
    .from('companies')
    .select('nip, name')
    .eq('id', company_id)
    .single()

  console.log('[KSeF] test_connection NIP:', company?.nip, 'company_id:', company_id)
  if (!company?.nip) {
    return { status: 400, body: { success: false, message: 'Firma nie ma NIP w bazie danych' } }
  }

  // Check env vars
  if (!ksefCredentials().length) {
    return { body: {
      success: false,
      message: 'Brak certyfikatu — skonfiguruj KSEF_ENTITY_CERT_PEM/KEY albo KSEF_CERT_PEM/KEY',
    } }
  }

  const client = createKsefClient({
    companyId: company_id,
    nip: company.nip,
    environment: 'production',
    authMethod: 'certificate',
    canReceiveInvoices: true,
    canSendInvoices: true,
  })

  const baseRecord = {
    company_id,
    nip: company.nip,
    enabled: true,
    environment: 'production' as const,
    auth_method: 'certificate' as const,
    last_verified_at: new Date().toISOString(),
    last_connection_test_at: new Date().toISOString(),
  }

  try {
    // ALWAYS do full XAdES auth — this is the only reliable way to check current state
    // This detects: cert expired, permissions removed, permissions changed
    console.log('[KSeF] test_connection: full XAdES auth for NIP:', company.nip)
    const tokens = await client.authenticateXades(company.nip)

    // Auth + permission probe succeeded
    console.log('[KSeF] Result:', {
      canReceive: tokens.canReceiveInvoices,
      canSend: tokens.canSendInvoices,
    })

    // Determine connection_status based on actual permissions
    let connectionStatus: string
    if (tokens.canReceiveInvoices || tokens.canSendInvoices) {
      connectionStatus = 'connected'
    } else {
      // Authenticated but zero permissions — edge case
      connectionStatus = 'no_permission'
    }

    const saveData = {
      ...baseRecord,
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      token_valid_until: tokens.validUntil,
      // ALWAYS use fresh values from KSeF — never preserve old values
      can_receive_invoices: tokens.canReceiveInvoices,
      can_send_invoices: tokens.canSendInvoices,
      connection_status: connectionStatus,
      certificate_status: 'aktywny',
      last_connection_test_status: 'success',
      last_error: null,
    }

    const { data: saved, error: saveError } = await supabase
      .from('ksef_integrations')
      .upsert(saveData, { onConflict: 'company_id' })
      .select()
      .single()

    if (saveError) {
      console.error('[KSeF] Save failed:', saveError)
      return { body: {
        success: false,
        message: `Połączenie OK ale błąd zapisu: ${saveError.message}`,
        hint: saveError.hint,
      } }
    }

    // Return with clear message about permissions
    const permissionMessage = [
      tokens.canReceiveInvoices ? '✓ Odbieranie faktur' : '✗ Brak uprawnień do odbierania',
      tokens.canSendInvoices ? '✓ Wysyłanie faktur' : '✗ Brak uprawnień do wysyłania',
    ].join(' | ')
    // Którym certyfikatem weszliśmy (okres przejściowy V-Task / PESEL)
    const via = tokens.credential === 'entity'
      ? ` (dostęp podmiotu${KSEF_ENTITY_TARGET.name ? ` ${KSEF_ENTITY_TARGET.name}` : ''})`
      : ksefCredentials().some(c => c.kind === 'entity') ? ` (stary dostęp osobisty – PESEL ${KSEF_GRANT_PESEL})` : ''

    return { body: {
      success: connectionStatus === 'connected',
      message: connectionStatus === 'connected'
        ? `Połączono${via} — ${permissionMessage}`
        : `Certyfikat aktywny ale brak uprawnień — ${permissionMessage}`,
      canReceiveInvoices: tokens.canReceiveInvoices,
      canSendInvoices: tokens.canSendInvoices,
      credential: tokens.credential,
      integration: saved,
    } }

  } catch (authError: any) {
    console.error('[KSeF] Auth failed:', {
      message: authError.message,
      noPermissions: authError.noPermissions,
      certInvalid: authError.certInvalid,
      statusCode: authError.statusCode,
    })

    let connectionStatus: string
    let certificateStatus: string
    let userMessage: string

    if (authError.noPermissions === true || authError.statusCode === 415) {
      // Certificate works but client removed permissions
      connectionStatus = 'no_permission'
      certificateStatus = 'aktywny'
      userMessage = `Uprawnienia zostały usunięte — klient musi ponownie nadać w portalu KSeF (${KSEF_PORTAL_URL}) uprawnienia ${KSEF_GRANT_WHO} (albo użyć „Połącz z KSeF” w kreatorze)`
    } else if (authError.certInvalid === true) {
      // Certificate itself is invalid/expired
      connectionStatus = 'auth_error'
      certificateStatus = 'brak'
      userMessage = `Certyfikat nieważny: ${authError.message}`
    } else {
      // Other error (network, KSeF down, etc.)
      connectionStatus = 'auth_error'
      certificateStatus = 'brak'
      userMessage = `Błąd połączenia: ${authError.message}`
    }

    // Always save the result — even failures update the database
    const saveData = {
      ...baseRecord,
      // Clear tokens if no_permission or auth_error
      ...(authError.noPermissions ? {} : {
        access_token: null,
        refresh_token: null,
        token_valid_until: null,
      }),
      can_receive_invoices: false,
      can_send_invoices: false,
      connection_status: connectionStatus,
      certificate_status: certificateStatus,
      last_connection_test_status: 'failed',
      last_error: authError.message,
    }

    await supabase
      .from('ksef_integrations')
      .upsert(saveData, { onConflict: 'company_id' })

    return { body: {
      success: false,
      message: userMessage,
      noPermissions: authError.noPermissions === true,
      certInvalid: authError.certInvalid === true,
    } }
  }
}
