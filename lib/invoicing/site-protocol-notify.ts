import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { getCompanyModules } from '@/lib/modules/server'
import { fmtMoney } from './site-protocols'
import { getsProtocolNotice, SITE_PROTOCOL_NOTIFICATION } from './site-protocol-notify-core'

/**
 * Protokolant wysłał protokół do zatwierdzenia: dzwonek w aplikacji firmy i push na telefon
 * dla wszystkich członków firmy poza Kadrami i księgowymi. Błędy tylko logujemy (wysyłka protokołu ma się udać).
 */
export async function notifyProtocolSubmitted(opts: {
  companyId: string
  protocolId: string
  number: string
  writerName: string
  site: string | null
  clientName: string | null
  netTotal: number
  corrected: boolean
}) {
  try {
    // Moduł wyłączony w firmie: bez dzwonka i pusha
    if (!(await getCompanyModules(opts.companyId)).site_protocols) return
    const supabase = createServiceRoleClient()
    const link = `/invoices/protokoly-robot/${opts.protocolId}`
    const title = `${opts.corrected ? 'Poprawiony protokół' : 'Nowy protokół'} ${opts.number} od ${opts.writerName}`
    const body = [
      [opts.site ? `Budowa: ${opts.site}` : null, opts.clientName ? `zleceniodawca: ${opts.clientName}` : null]
        .filter(Boolean)
        .join(', '),
      `Wartość netto: ${fmtMoney(opts.netTotal)} грн. Sprawdź i zatwierdź, a szkic faktury powstanie od razu.`,
    ]
      .filter(Boolean)
      .join('\n')
    const { error } = await supabase.from('client_notifications').insert({
      company_id: opts.companyId,
      title,
      body,
      type: SITE_PROTOCOL_NOTIFICATION,
      status: 'unread',
      metadata: { kind: 'site_protocol', protocol_id: opts.protocolId, link },
    })
    if (error) console.error('[site-protocols] powiadomienie:', error.message)

    const { data: members } = await supabase
      .from('company_users')
      .select('user_id, role')
      .eq('company_id', opts.companyId)
    const ids = [
      ...new Set((members ?? []).filter(m => getsProtocolNotice(m.role as string)).map(m => m.user_id as string)),
    ]
    await Promise.all(
      ids.map(id =>
        sendPushToUser(id, {
          title,
          body: body.split('\n')[0] || title,
          url: link,
          companyId: opts.companyId,
          tag: `site-protocol-${opts.protocolId}`,
        }).catch(() => 0),
      ),
    )
  } catch (e) {
    console.error('[site-protocols] powiadomienie:', (e as Error).message)
  }
}
