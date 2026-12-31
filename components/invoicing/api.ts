import type { CorrectionInfo } from '@/lib/invoicing/correction-links'
import type { ThirdParty } from '@/lib/invoicing/third-parties'
import { api } from '@/lib/http/client'

export { api }

/**
 * Dopasowanie operacji z wyciągu. Gdy serwer uzna powiązanie za wątpliwe (409 needs_confirm),
 * pytamy użytkownika i dopiero po potwierdzeniu wysyłamy ponownie. Zwraca null, gdy użytkownik zrezygnował.
 */
export async function matchBankTx<T = unknown>(txId: string, body: Record<string, unknown>): Promise<T | null> {
  const url = `/api/invoicing/bank/transactions/${txId}`
  try {
    return await api<T>(url, { method: 'POST', body: JSON.stringify(body) })
  } catch (e) {
    const data = (e as Error & { data?: { needs_confirm?: boolean; warnings?: string[] } }).data
    if (!data?.needs_confirm) throw e
    const ok = window.confirm(
      `${(data.warnings ?? [(e as Error).message]).join('\n')}\n\nCzy na pewno powiązać ten przelew z tą fakturą?`,
    )
    if (!ok) return null
    return api<T>(url, { method: 'POST', body: JSON.stringify({ ...body, confirm: true }) })
  }
}

export interface SalesInvoiceListRow {
  id: string
  kind: string
  status: 'draft' | 'issued' | 'cancelled'
  number: string | null
  issue_date: string
  sale_date: string | null
  due_date: string | null
  buyer_name: string | null
  buyer_nip: string | null
  buyer_tax_id: string | null
  currency: string
  net_total: number
  vat_total: number
  gross_total: number
  corrections_total?: number | null
  /** Kwoty w PLN (faktury walutowe po kursie НБУ); null, gdy nie da się przeliczyć */
  net_pln?: number | null
  vat_pln?: number | null
  gross_pln?: number | null
  payment_status: string
  paid_amount: number
  /** Część rozliczona kompensatą / potrąceniem (nie przelewem ani gotówką) */
  offset_amount?: number
  ksef_status: string
  ksef_number: string | null
  ksef_error: string | null
  /** Procedura OSS: kraj konsumenta (faktura poza KSeF) */
  oss_country?: string | null
  /** „Nie wysyłaj do KSeF”: kiedy zaznaczono (null = faktura czeka na wysyłkę normalnie) */
  ksef_skipped_at?: string | null
  /** 'photo' = faktura z wgranego pliku/zdjęcia (wystawiona poza MiSK) */
  photo_kind?: string | null
  corrected_invoice_id: string | null
  /** Korekta: numer KSeF faktury korygowanej (bez corrected_invoice_id = faktura pobrana z KSeF) */
  corrected_ksef_number?: string | null
  /** Powiązanie z korektami (lib/invoicing/correction-links.ts) */
  corrections?: CorrectionInfo['corrections']
  correction_of?: CorrectionInfo['correction_of']
  gross_after_corrections?: number
  corrected_to_zero?: boolean
  converted_invoice_id?: string | null
  proforma_id?: string | null
  /** app: wystawiona w aplikacji; ksef: faktura sprzedaży pobrana z KSeF */
  source?: 'app' | 'ksef' | 'archive'
  /** Faktura z KSeF wystawiona poza MiSKA po włączeniu „Fakturuję tylko w MiSKA” */
  outside_app?: boolean
  project_id?: string | null
  /** Ścieżka akceptacji przed KSeF: pending | approved | rejected (null = bez akceptacji) */
  approval_status?: string | null
  approval_step?: number | null
  /** kiedy MiSK wysłał fakturę e-mailem (invoiceEditable) */
  last_emailed_at?: string | null
  /** Kto utworzył / wystawił (imię i nazwisko) i jakim kanałem powstał szkic */
  created_by_name?: string | null
  /** Numer telefonu autora (dla faktur z WhatsAppa: po nim rozpoznajemy osobę) */
  created_by_phone?: string | null
  issued_by_name?: string | null
  created_via?: string | null
  created_at?: string | null
}

/** Kanał, którym powstała faktura (sales_invoices.created_via). */
export const CREATED_VIA_LABEL: Record<string, string> = {
  app: 'ręcznie w aplikacji',
  protocol: 'z protokołu (MiSKa)',
  whatsapp: 'z protokołu przez WhatsApp (MiSKa)',
  recurring: 'faktura cykliczna',
  proforma: 'z proformy',
}

/** Krótki opis „kto wystawił” do listy faktur, np. „Anna Nowak · z protokołu (MiSKa)”. */
export function authorshipShort(r: SalesInvoiceListRow): string | null {
  if (r.source === 'ksef') return 'spoza aplikacji (pobrana z KSeF)'
  if (r.source === 'archive') return 'z poprzedniego programu (import)'
  // Zawsze autor (kto utworzył); wystawiający tylko, gdy to ktoś inny
  const issuer =
    r.status !== 'draft' && r.issued_by_name && r.issued_by_name !== r.created_by_name
      ? `wystawił(a): ${r.issued_by_name}`
      : null
  const via = r.created_via && r.created_via !== 'app' ? (CREATED_VIA_LABEL[r.created_via] ?? null) : null
  return [r.created_by_name || null, via, issuer].filter(Boolean).join(' · ') || null
}

export interface AdvanceRef {
  id: string
  number: string | null
  issue_date: string
  ksef_number: string | null
  gross_total: number
  corrections_total?: number | null
  vat_breakdown: { rate: string; group?: string; net: number; vat: number; gross: number; vat_pln?: number }[]
}

export const INVOICE_KIND_LABEL: Record<string, string> = {
  VAT: 'Faktura VAT',
  KOR: 'Faktura korygująca',
  KOR_ZAL: 'Korekta faktury zaliczkowej',
  KOR_ROZ: 'Korekta faktury końcowej',
  ZAL: 'Faktura zaliczkowa',
  ROZ: 'Faktura końcowa (rozliczeniowa)',
  UPR: 'Faktura uproszczona',
  PRO: 'Faktura proforma',
}

export interface AdvanceStateInfo {
  gross: number
  breakdown: AdvanceRef['vat_breakdown']
}

export interface SalesInvoiceItem {
  id?: string
  position?: number
  is_before?: boolean
  product_id?: string | null
  name: string
  pkwiu?: string | null
  gtu?: string | null
  unit: string
  quantity: number | string
  unit_price: number | string
  discount_pct: number | string
  vat_rate: string
  net?: number
  vat?: number
  gross?: number
}

export interface SalesInvoice extends SalesInvoiceListRow {
  company_id: string
  project_id?: string | null
  place_of_issue: string | null
  contract_number?: string | null
  contract_date?: string | null
  order_number?: string | null
  order_date?: string | null
  buyer_eori?: string | null
  third_parties?: ThirdParty[] | null
  payment_method: string
  bank_account_id: string | null
  bank_account: string | null
  exchange_rate: number | null
  exchange_rate_date: string | null
  exchange_rate_table: string | null
  calc_from: 'net' | 'gross'
  seller: {
    name?: string
    nip?: string
    address?: string
    postal_code?: string
    city?: string
    country?: string
    email?: string | null
    phone?: string | null
    bdo?: string | null
    eori?: string | null
  }
  buyer_id_type: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  buyer_eu_code: string | null
  buyer_address: string | null
  buyer_postal_code: string | null
  buyer_city: string | null
  buyer_country: string
  buyer_email: string | null
  vat_total_pln: number | null
  vat_breakdown: { rate: string; net: number; vat: number; gross: number; vat_pln?: number }[]
  exemption_type: string | null
  exemption_basis: string | null
  split_payment: boolean
  /** Na fakturze link „Zapłać” i kod QR do przelewu (strona /f/[token]/zaplac) */
  payment_link?: boolean
  /** Token publicznego linku (tylko w aplikacji; w podglądzie publicznym usunięty) */
  share_token?: string | null
  /** Pełny adres strony płatności (podgląd publiczny i protokolanta) */
  payment_url?: string | null
  /** Język wydruku: 'pl', 'en', 'de' albo dwujęzyczna: 'pl-de', 'pl-en', 'pl-cs' */
  doc_language?: string | null
  /** Skąd kurs: 'nbp' (SK 'ecb', UA 'nbu'), 'manual', 'original' (korekta – kurs faktury pierwotnej) */
  exchange_rate_source?: string | null
  /** Rodzaj transakcji (lib/invoicing/foreign-trade.ts) */
  transaction_type?: string | null
  vies_status?: string | null
  vies_checked_at?: string | null
  vies_request_id?: string | null
  vies_name?: string | null
  vies_address?: string | null
  classification_confirmed_at?: string | null
  classification_fingerprint?: string | null
  classification_requested_at?: string | null
  reverse_charge: boolean
  cash_method: boolean
  self_billing?: boolean
  margin_procedure?: string | null
  /** Procedura OSS: 'services' albo 'goods' */
  oss_supply?: string | null
  notes: string | null
  corrected_number: string | null
  corrected_issue_date: string | null
  corrected_ksef_number: string | null
  correction_type: 'amount' | 'non_amount' | null
  correction_reason: string | null
  order_total?: number | null
  advance_amount?: number | null
  advance_invoices?: AdvanceRef[]
  /** Zaliczka po wystawionych korektach (ZAL) albo przed tą korektą (KOR_ZAL) – liczy serwer */
  advance_state?: AdvanceStateInfo | null
  last_emailed_at?: string | null
  last_reminder_at?: string | null
  reminders_sent?: number
  reminders_disabled?: boolean
  ksef_sent_at: string | null
  ksef_accepted_at: string | null
  has_xml?: boolean
  has_upo?: boolean
  ksef_qr_url?: string | null
  /** Logo firmy z ustawień faktur (data URL) */
  seller_logo?: string | null
  /** Szablon wyglądu zapisany przy wystawieniu (lib/invoicing/print-template.ts) */
  print_template?: string | null
}

export type KsefTone = 'todo' | 'muted' | 'info' | 'ok' | 'bad'
export const KSEF_STATUS: Record<string, { label: string; tone: KsefTone }> = {
  not_sent: { label: 'nie wysłana', tone: 'todo' },
  queued: { label: 'w kolejce', tone: 'info' },
  sending: { label: 'wysyłanie', tone: 'info' },
  processing: { label: 'KSeF przetwarza', tone: 'info' },
  accepted: { label: 'w KSeF', tone: 'ok' },
  rejected: { label: 'odrzucona', tone: 'bad' },
  error: { label: 'błąd wysyłki', tone: 'bad' },
  oss: { label: 'poza KSeF (OSS)', tone: 'muted' },
}

/**
 * Wygląd znaczka statusu KSeF. Zielony tylko „w KSeF”: „nie wysłana” była zielona jak przyjęta
 * (wariant secondary = kolor marki), więc niewysłane faktury wyglądały na załatwione (audyt 17.12.2026).
 */
export function ksefBadgeProps(tone: KsefTone): {
  variant: 'default' | 'destructive' | 'outline'
  className?: string
} {
  if (tone === 'ok') return { variant: 'default' }
  if (tone === 'bad') return { variant: 'destructive' }
  if (tone === 'info')
    return {
      variant: 'outline',
      className: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200',
    }
  // „poza KSeF (OSS)” – neutralnie; „nie wysłana” (todo) czeka na ruch użytkownika – bursztyn
  if (tone === 'muted') return { variant: 'outline' }
  return {
    variant: 'outline',
    className:
      'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200',
  }
}

/** Status KSeF do wyświetlenia: faktury OSS są poza KSeF. */
export const ksefStatusOf = (r: { ksef_status: string; oss_country?: string | null }) =>
  (r.oss_country ? KSEF_STATUS.oss : KSEF_STATUS[r.ksef_status]) ?? KSEF_STATUS.not_sent

export const INVOICE_STATUS: Record<string, string> = {
  draft: 'szkic',
  issued: 'wystawiona',
  cancelled: 'anulowana',
}
