import { createServiceRoleClient } from '@/lib/supabase/server'
import { ksefVerificationUrl } from '@/lib/ksef/send-invoices'
import { sha256b64 } from './invoice-xml'
import { getCompanyModules } from '@/lib/modules/server'
import type { SiteProtocol } from './site-protocols'
import { appBaseUrl } from './invoice-email'
import { logoForInvoice } from './print-snapshot'
import { paymentPageUrl, showPaymentLink, type PaymentInvoice } from './payment-link'

/**
 * Dane faktury do podglądu poza firmą: publiczny link dla odbiorcy (/f/[token]) i widok protokolanta.
 * Tylko to, co jest na fakturze, plus protokoły odbioru, na podstawie których ją wystawiono.
 */

/** Protokół do podglądu poza firmą (bez pól wewnętrznych). */
export type PublicSiteProtocol = Omit<
  SiteProtocol,
  'company_id' | 'writer_id' | 'signed_file' | 'reject_reason' | 'invoice_id'
> & {
  has_signed_file: boolean
  signed_file_name: string | null
}

export function publicSiteProtocol(p: SiteProtocol): PublicSiteProtocol {
  const {
    company_id: _c,
    writer_id: _w,
    signed_file,
    reject_reason: _r,
    invoice_id: _i,
    ...rest
  } = p as SiteProtocol & Record<string, unknown>
  const clean = { ...rest } as Record<string, unknown>
  for (const k of ['created_by', 'approved_by', 'number_seq', 'number_year']) delete clean[k]
  return {
    ...(clean as Omit<PublicSiteProtocol, 'has_signed_file' | 'signed_file_name'>),
    has_signed_file: !!signed_file,
    signed_file_name: signed_file?.name ?? null,
  }
}

export interface PublicAttachment {
  id: string
  file_name: string
  mime_type: string | null
}

/** Pola faktury pokazywane na publicznym linku /f/… (to, co jest na wydruku faktury). */
export const PUBLIC_INVOICE_FIELDS = [
  'id',
  'number',
  'kind',
  'status',
  'doc_language',
  'print_template',
  'issue_date',
  'sale_date',
  'due_date',
  'place_of_issue',
  'seller',
  'buyer_name',
  'buyer_nip',
  'buyer_tax_id',
  'buyer_id_type',
  'buyer_eu_code',
  'buyer_eori',
  'buyer_address',
  'buyer_postal_code',
  'buyer_city',
  'buyer_country',
  'third_parties',
  'currency',
  'exchange_rate',
  'exchange_rate_date',
  'exchange_rate_table',
  'exchange_rate_source',
  'calc_from',
  'net_total',
  'vat_total',
  'gross_total',
  'vat_breakdown',
  'vat_total_pln',
  'net_pln',
  'vat_pln',
  'gross_pln',
  'payment_method',
  'payment_status',
  'paid_amount',
  'bank_account',
  'split_payment',
  'reverse_charge',
  'margin_procedure',
  'self_billing',
  'cash_method',
  'oss_country',
  'oss_supply',
  'exemption_basis',
  'exemption_type',
  'transaction_type',
  'notes',
  'contract_number',
  'contract_date',
  'order_number',
  'order_date',
  'order_total',
  'advance_amount',
  'advance_invoices',
  'corrected_number',
  'corrected_issue_date',
  'corrected_ksef_number',
  'correction_reason',
  'correction_type',
  'retention_amount',
  'retention_due_date',
  'offset_amount',
  'corrections_total',
  'ksef_number',
  'ksef_status',
] as const

export async function publicInvoicePayload(
  inv: Record<string, unknown> & { id: string; company_id: string },
  origin?: string,
) {
  const supabase = createServiceRoleClient()
  const [{ data: items }, modules, logo, { data: protocols }, { data: attachments }] = await Promise.all([
    supabase
      .from('sales_invoice_items')
      .select(
        'id, position, is_before, name, pkwiu, gtu, unit, quantity, unit_price, discount_pct, vat_rate, net, vat, gross',
      )
      .eq('invoice_id', inv.id)
      .order('is_before')
      .order('position'),
    // Dopisek o aplikacji: wyłączany w Ustawieniach programu firmy (moduł app_footer)
    getCompanyModules(String(inv.company_id)),
    // Logo zapisane przy wystawieniu (szablon faktury z dnia wystawienia)
    logoForInvoice(inv),
    // Protokoły z programu (od protokolantów), z których powstała faktura
    supabase.from('site_protocols').select('*').eq('invoice_id', inv.id).order('protocol_date'),
    // Protokoły dołączone jako pliki (np. podpisany skan z maila)
    supabase
      .from('sales_invoice_attachments')
      .select('id, file_name, mime_type')
      .eq('invoice_id', inv.id)
      .eq('kind', 'work_protocol')
      .order('created_at'),
  ])
  const seller = (inv.seller ?? {}) as { nip?: string }
  const qr =
    inv.ksef_status === 'accepted' && inv.ksef_number && inv.xml_content && seller.nip
      ? ksefVerificationUrl(
          seller.nip,
          String(inv.issue_date),
          (inv.xml_hash as string) || sha256b64(String(inv.xml_content)),
        )
      : null
  // Link „Zapłać” (zaznaczony przy wystawianiu): strona płatności z danymi do przelewu i kodem QR
  const payment_url =
    showPaymentLink(inv as PaymentInvoice) && inv.share_token
      ? paymentPageUrl(appBaseUrl(origin), String(inv.share_token))
      : null
  // Tylko dane widoczne na fakturze: lista DOZWOLONYCH pól (E-12). Nowa kolumna w sales_invoices nie trafi
  // na publiczny link, dopóki ktoś świadomie nie dopisze jej do PUBLIC_INVOICE_FIELDS.
  const pub: Record<string, unknown> = {}
  for (const k of PUBLIC_INVOICE_FIELDS) if (k in inv) pub[k] = inv[k]
  return {
    invoice: { ...pub, ksef_qr_url: qr, payment_url, has_xml: !!inv.xml_content, seller_logo: logo },
    items: items ?? [],
    app_footer: modules.app_footer,
    protocols: ((protocols ?? []) as SiteProtocol[]).map(p =>
      publicSiteProtocol({ ...p, net_total: Number(p.net_total ?? 0) }),
    ),
    attachments: (attachments ?? []) as PublicAttachment[],
  }
}
