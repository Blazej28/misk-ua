import { readChecked, readLogged } from '@/lib/supabase/checked'
import { ksefEnvironment } from '@/lib/ksef/environment'
import { KSEF_ENTITY_TARGET } from '@/lib/ksef/grant-target'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { sealKsefTokens } from '@/lib/ksef/token-at-rest'

/**
 * Sprawdzenie połączenia z KSeF (pełne logowanie: token firmy, certyfikat księgowej, a certyfikat platformy
 * tylko gdy włączony – lib/ksef/ksef-client.ts) i zapis wyniku w ksef_integrations. Używa go
 * „Testuj połączenie” w kreatorze i okno „Połącz z KSeF” po utworzeniu tokena firmy.
 */
export async function testKsefConnection(company_id: string): Promise<{ status?: number; body: Record<string, any> }> {
  const supabase = createServiceRoleClient()

  // Get company NIP
  const { data: company } = await readChecked(
    supabase.from('companies').select('nip, name').eq('id', company_id).single(),
  )

  if (!company?.nip) {
    return { status: 400, body: { success: false, message: 'Firma nie ma NIP w bazie danych' } }
  }

  const client = createKsefClient({
    companyId: company_id,
    nip: company.nip,
    environment: ksefEnvironment(),
    authMethod: 'certificate',
    canReceiveInvoices: true,
    canSendInvoices: true,
  })

  const baseRecord = {
    company_id,
    nip: company.nip,
    enabled: true,
    environment: ksefEnvironment(),
    auth_method: 'certificate' as const,
    last_verified_at: new Date().toISOString(),
    last_connection_test_at: new Date().toISOString(),
  }

  try {
    // ALWAYS do full XAdES auth — this is the only reliable way to check current state
    // This detects: cert expired, permissions removed, permissions changed
    const tokens = await client.authenticateXades(company.nip)

    // Auth + permission probe succeeded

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
      .upsert(sealKsefTokens(saveData), { onConflict: 'company_id' })
      // Do przeglądarki bez tokenów KSeF
      .select(
        'id, company_id, nip, enabled, environment, auth_method, can_receive_invoices, can_send_invoices, connection_status, last_verified_at, last_sync_at, last_error, created_at, updated_at, sync_subject_types, sync_start_date',
      )
      .single()

    if (saveError) {
      console.error('[KSeF] Save failed:', saveError)
      return {
        body: {
          success: false,
          message: `Połączenie OK ale błąd zapisu: ${saveError.message}`,
          hint: saveError.hint,
        },
      }
    }

    // Return with clear message about permissions
    const permissionMessage = [
      tokens.canReceiveInvoices ? '✓ Odbieranie faktur' : '✗ Brak uprawnień do odbierania',
      tokens.canSendInvoices ? '✓ Wysyłanie faktur' : '✗ Brak uprawnień do wysyłania',
    ].join(' | ')
    // Którym certyfikatem weszliśmy (okres przejściowy V-Task / PESEL)
    const via = tokens.credentialOwner
      ? ` (${tokens.credential === 'company_token' ? 'token firmy' : 'certyfikat księgowej'}: ${tokens.credentialOwner})`
      : tokens.credential === 'company_token'
        ? ' (token firmy)'
        : tokens.credential === 'entity'
          ? ` (dostęp podmiotu${KSEF_ENTITY_TARGET.name ? ` ${KSEF_ENTITY_TARGET.name}` : ''})`
          : tokens.credential === 'personal'
            ? ' (stary dostęp osobisty)'
            : ''

    return {
      body: {
        success: connectionStatus === 'connected',
        message:
          connectionStatus === 'connected'
            ? `Połączono${via} — ${permissionMessage}`
            : `Certyfikat aktywny ale brak uprawnień — ${permissionMessage}`,
        canReceiveInvoices: tokens.canReceiveInvoices,
        canSendInvoices: tokens.canSendInvoices,
        credential: tokens.credential,
        integration: saved,
      },
    }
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
      userMessage = `KSeF przyjął logowanie, ale nie ma uprawnień do faktur tej firmy. Kliknij „Połącz z KSeF” (Profil Zaufany, token albo certyfikat firmy), żeby utworzyć nowy token firmy.`
    } else if (authError.noConnection === true) {
      connectionStatus = 'not_connected'
      certificateStatus = 'brak'
      userMessage = authError.message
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

    // Chwilowa awaria (sieć, KSeF niedostępny, 5xx): nie zmieniamy stanu połączenia ani tokenów – inaczej test
    // w czasie awarii KSeF wyłączał firmie automatyczne pobieranie faktur (audyt architektury 20.12.2026, AR2-N08)
    const transient =
      authError.noPermissions !== true &&
      authError.statusCode !== 415 &&
      authError.noConnection !== true &&
      authError.certInvalid !== true
    if (transient) {
      const { data: existing } = await readLogged(
        supabase
          .from('ksef_integrations')
          .update({
            last_connection_test_status: 'failed',
            last_error: authError.message,
            updated_at: new Date().toISOString(),
          })
          .eq('company_id', company_id)
          .select('company_id'),
      )
      if (existing?.length)
        return {
          body: {
            success: false,
            message: `${userMessage}. To wygląda na chwilową awarię – połączenie z KSeF zostaje bez zmian, spróbuj za kilka minut.`,
          },
        }
    }

    // Always save the result — even failures update the database
    const saveData = {
      ...baseRecord,
      // Clear tokens if no_permission or auth_error
      ...(authError.noPermissions
        ? {}
        : {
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

    await supabase.from('ksef_integrations').upsert(saveData, { onConflict: 'company_id' })

    return {
      body: {
        success: false,
        message: userMessage,
        noPermissions: authError.noPermissions === true,
        certInvalid: authError.certInvalid === true,
      },
    }
  }
}
