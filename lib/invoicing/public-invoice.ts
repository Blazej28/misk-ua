import { createServiceRoleClient } from '@/lib/supabase/server'
import { ksefVerificationUrl } from '@/lib/ksef/send-invoices'
import { sha256b64 } from './invoice-xml'
import { getCompanyModules } from '@/lib/modules/server'
import type { SiteProtocol } from './site-protocols'
import { appBaseUrl } from './invoice-email'
import { paymentPageUrl, showPaymentLink, type PaymentInvoice } from './payment-link'

/**
 * Dane faktury do podglądu poza firmą: publiczny link dla odbiorcy (/f/[token]) i widok protokolanta.
 * Tylko to, co jest na fakturze, plus protokoły odbioru, na podstawie których ją wystawiono.
 */

/** Protokół do podglądu poza firmą (bez pól wewnętrznych). */
export type PublicSiteProtocol = Omit<SiteProtocol, 'company_id' | 'writer_id' | 'signed_file' | 'reject_reason' | 'invoice_id'> & {
  has_signed_file: boolean
  signed_file_name: string | null
}

export function publicSiteProtocol(p: SiteProtocol): PublicSiteProtocol {
  const { company_id: _c, writer_id: _w, signed_file, reject_reason: _r, invoice_id: _i, ...rest } = p as SiteProtocol & Record<string, unknown>
  const clean = { ...rest } as Record<string, unknown>
  for (const k of ['created_by', 'approved_by', 'number_seq', 'number_year']) delete clean[k]
  return { ...(clean as Omit<PublicSiteProtocol, 'has_signed_file' | 'signed_file_name'>), has_signed_file: !!signed_file, signed_file_name: signed_file?.name ?? null }
}

export interface PublicAttachment {
  id: string
  file_name: string
  mime_type: string | null
}

export async function publicInvoicePayload(inv: Record<string, unknown> & { id: string; company_id: string }, origin?: string) {
  const supabase = createServiceRoleClient()
  const [{ data: items }, modules, logo, { data: protocols }, { data: attachments }] = await Promise.all([
    supabase
      .from('sales_invoice_items')
      .select('id, position, is_before, name, pkwiu, gtu, unit, quantity, unit_price, discount_pct, vat_rate, net, vat, gross')
      .eq('invoice_id', inv.id)
      .order('is_before')
      .order('position'),
    // Dopisek o aplikacji: wyłączany w Ustawieniach programu firmy (moduł app_footer)
    getCompanyModules(String(inv.company_id)),
    supabase.from('invoice_settings').select('logo_data').eq('company_id', inv.company_id).maybeSingle(),
    // Protokoły z programu (od protokolantów), z których powstała faktura
    supabase.from('site_protocols').select('*').eq('invoice_id', inv.id).order('protocol_date'),
    // Protokoły dołączone jako pliki (np. podpisany skan z maila)
    supabase.from('sales_invoice_attachments').select('id, file_name, mime_type').eq('invoice_id', inv.id).eq('kind', 'work_protocol').order('created_at'),
  ])
  const seller = (inv.seller ?? {}) as { nip?: string }
  const qr =
    inv.ksef_status === 'accepted' && inv.ksef_number && inv.xml_content && seller.nip
      ? ksefVerificationUrl(seller.nip, String(inv.issue_date), (inv.xml_hash as string) || sha256b64(String(inv.xml_content)))
      : null
  // Link „Zapłać” (zaznaczony przy wystawianiu): strona płatności z danymi do przelewu i kodem QR
  const payment_url =
    showPaymentLink(inv as PaymentInvoice) && inv.share_token ? paymentPageUrl(appBaseUrl(origin), String(inv.share_token)) : null
  // Tylko dane widoczne na fakturze
  const {
    xml_content: _x,
    ksef_upo: _u,
    created_by: _c,
    share_token: _t,
    ksef_session_ref: _s,
    ksef_invoice_ref: _r,
    ksef_error: _e,
    source_protocol: _p,
    ...pub
  } = inv
  return {
    invoice: { ...pub, ksef_qr_url: qr, payment_url, has_xml: !!inv.xml_content, seller_logo: (logo.data?.logo_data as string | null | undefined) ?? null },
    items: items ?? [],
    app_footer: modules.app_footer,
    protocols: ((protocols ?? []) as SiteProtocol[]).map(p => publicSiteProtocol({ ...p, net_total: Number(p.net_total ?? 0) })),
    attachments: (attachments ?? []) as PublicAttachment[],
  }
}
