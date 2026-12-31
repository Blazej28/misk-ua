import { ksefEnvironment } from '@/lib/ksef/environment'
import { isMiskKsefNumber } from '@/lib/invoicing/misk-delivery-core'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { extractDueDate } from '@/lib/invoicing/purchase-due'
import { applyPaidOnSpotToInvoice } from '@/lib/invoicing/paid-on-spot'
import { openKsefTokens, sealKsefTokens } from '@/lib/ksef/token-at-rest'

export interface XmlInvoiceRef {
  id: string
  company_id: string
  ksef_number: string
  xml_content?: string | null
  due_date?: string | null
}

/**
 * XML faktury (FA) z bazy, a gdy go nie ma: pobiera z KSeF i zapisuje w ksef_imported_invoices.xml_content.
 * Rzuca błąd z komunikatem dla użytkownika.
 */
export async function ensureInvoiceXml(invoice: XmlInvoiceRef): Promise<string> {
  if (invoice.xml_content) return invoice.xml_content
  // Faktura dostarczona z MiSK (numer „MISK-…”): XML z faktury sprzedawcy, nie z KSeF
  if (isMiskKsefNumber(invoice.ksef_number)) {
    const { miskInvoiceXml } = await import('@/lib/invoicing/misk-delivery')
    const xml = await miskInvoiceXml(invoice.id)
    if (xml) return xml
    throw new Error('Faktura wystawiona w MiSK – sprzedawca ją anulował albo nie da się odtworzyć pliku')
  }
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: storedIntegration }] = await Promise.all([
    supabase.from('companies').select('nip').eq('id', invoice.company_id).maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select('access_token, refresh_token, token_valid_until')
      .eq('company_id', invoice.company_id)
      .maybeSingle(),
  ])
  const integration = openKsefTokens(storedIntegration)
  if (!company?.nip) throw new Error('Firma bez NIP')
  try {
    const client = createKsefClient({
      companyId: invoice.company_id,
      nip: company.nip,
      environment: ksefEnvironment(),
      authMethod: 'certificate',
      canReceiveInvoices: true,
      canSendInvoices: false,
    })
    if (integration?.access_token) {
      client.setTokens(
        integration.access_token,
        integration.refresh_token ?? '',
        integration.token_valid_until ?? new Date(0).toISOString(),
      )
    }
    if (!client.isTokenValid()) {
      const t = await client.authenticateXades(company.nip)
      client.setTokens(t.accessToken, t.refreshToken, t.validUntil)
      await supabase
        .from('ksef_integrations')
        .update(
          sealKsefTokens({
            access_token: t.accessToken,
            refresh_token: t.refreshToken,
            token_valid_until: t.validUntil,
          }),
        )
        .eq('company_id', invoice.company_id)
    }
    const xml = await client.downloadInvoiceXml(company.nip, invoice.ksef_number)
    await supabase
      .from('ksef_imported_invoices')
      .update({
        xml_content: xml,
        xml_downloaded_at: new Date().toISOString(),
        // Termin płatności z XML, o ile nie wpisano go wcześniej ręcznie
        ...(invoice.due_date ? {} : { due_date: extractDueDate(xml), due_date_checked_at: new Date().toISOString() }),
      })
      .eq('id', invoice.id)
    await applyPaidOnSpotToInvoice(invoice.id).catch(e =>
      console.error('[invoice-xml] paid-on-spot:', (e as Error).message),
    )
    return xml
  } catch (e: unknown) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const err = e as any
    const detail = err?.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionDescription
    throw new Error(`Nie udało się pobrać XML z KSeF: ${detail ?? err?.message}`)
  }
}
