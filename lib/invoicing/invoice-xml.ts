import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { deliveryNumbersOf } from './offer-store'
import { buildFa3Xml, checkFa3Invoice, type Fa3Invoice, type Fa3Item } from './fa3-xml'
import { isCorrectionKind } from './kinds'

/**
 * XML FA(3) dla faktury z bazy. Faktura wysłana do KSeF ma zapisany XML (xml_content),
 * który zwracamy bez zmian, bo jego skrót jest w KSeF i w kodzie QR.
 */
export async function getInvoiceXml(
  invoiceId: string,
  opts: { persist?: boolean } = {},
): Promise<{ xml: string; hash: string; number: string | null; stored: boolean } | { errors: string[] }> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('*').eq('id', invoiceId).maybeSingle()
  if (!inv) return { errors: ['Nie znaleziono faktury'] }
  if (inv.kind === 'PRO') return { errors: ['Proforma nie ma XML FA(3). Zamień ją na fakturę VAT.'] }
  if (inv.xml_content) {
    return { xml: inv.xml_content, hash: inv.xml_hash ?? sha256b64(inv.xml_content), number: inv.number, stored: true }
  }
  if (inv.status !== 'issued') return { errors: ['XML powstaje dla wystawionej faktury (szkic nie ma numeru)'] }
  const { data: items } = await supabase
    .from('sales_invoice_items')
    .select('*')
    .eq('invoice_id', invoiceId)
    .order('is_before', { ascending: false })
    .order('position')
  if (isCorrectionKind(inv.kind) && inv.corrected_invoice_id) {
    const { data: orig } = await supabase
      .from('sales_invoices')
      .select(
        'buyer_id_type, buyer_nip, buyer_eu_code, buyer_tax_id, buyer_name, buyer_address, buyer_postal_code, buyer_city, buyer_country',
      )
      .eq('id', inv.corrected_invoice_id)
      .maybeSingle()
    if (orig) inv.corrected_buyer = orig
  } else if (isCorrectionKind(inv.kind) && inv.corrected_ksef_number) {
    const { ksefOriginalBuyer } = await import('./ksef-correction')
    const buyer = await ksefOriginalBuyer(inv.company_id, inv.corrected_ksef_number)
    if (buyer) inv.corrected_buyer = buyer
  }
  // Faktura z WZ: numery WZ w polu Fa/WZ
  if (!isCorrectionKind(inv.kind)) inv.wz_numbers = await deliveryNumbersOf(invoiceId)
  const errors = checkFa3Invoice(inv as Fa3Invoice, (items ?? []) as Fa3Item[])
  if (errors.length) return { errors }
  const xml = buildFa3Xml(inv as Fa3Invoice, (items ?? []) as Fa3Item[])
  const hash = sha256b64(xml)
  if (opts.persist) {
    await supabase.from('sales_invoices').update({ xml_content: xml, xml_hash: hash }).eq('id', invoiceId)
  }
  return { xml, hash, number: inv.number, stored: false }
}

export function sha256b64(xml: string): string {
  return crypto.createHash('sha256').update(Buffer.from(xml, 'utf8')).digest('base64')
}
