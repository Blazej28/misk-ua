import { createClient } from '@supabase/supabase-js'

/**
 * Verify if user has permissions to perform KSeF operations
 * Checks if integration exists and has required permissions
 */
export async function verifyKsefPermissions(
  companyId: string,
  requiredPermission: 'receive' | 'send' = 'receive'
) {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  )

  try {
    // Get integration record
    const { data: integration, error } = await supabase
      .from('ksef_integrations')
      .select('connection_status, can_receive_invoices, can_send_invoices, last_verified_at')
      .eq('company_id', companyId)
      .maybeSingle()

    if (error) {
      console.error('[v0] KSeF permission check error:', error)
      return {
        authorized: false,
        reason: 'database_error',
        message: 'Błąd sprawdzania uprawnień'
      }
    }

    if (!integration) {
      return {
        authorized: false,
        reason: 'no_integration',
        message: 'KSeF nie jest skonfigurowany dla tej firmy'
      }
    }

    // Check if connected
    if (integration.connection_status !== 'connected') {
      return {
        authorized: false,
        reason: 'not_connected',
        message: 'Brak aktywnego połączenia z KSeF'
      }
    }

    // Check specific permission
    if (requiredPermission === 'receive' && !integration.can_receive_invoices) {
      return {
        authorized: false,
        reason: 'no_receive_permission',
        message: 'Brak uprawnień do pobierania faktur z KSeF'
      }
    }

    if (requiredPermission === 'send' && !integration.can_send_invoices) {
      return {
        authorized: false,
        reason: 'no_send_permission',
        message: 'Brak uprawnień do wysyłania faktur do KSeF'
      }
    }

    // All checks passed
    return {
      authorized: true,
      reason: 'authorized',
      message: 'Uprawnienia OK',
      canReceive: integration.can_receive_invoices,
      canSend: integration.can_send_invoices,
      lastVerified: integration.last_verified_at
    }
  } catch (error) {
    console.error('[v0] KSeF permission check exception:', error)
    return {
      authorized: false,
      reason: 'exception',
      message: 'Błąd systemowy przy sprawdzaniu uprawnień'
    }
  }
}
