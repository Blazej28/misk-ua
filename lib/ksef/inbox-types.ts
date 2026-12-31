// Wspólne typy i słowniki dla etapu 1 (pobrane faktury KSeF). Bez importów serwerowych.

export type InvoicingMode = 'external' | 'in_app'
export type ReviewStatus = 'new' | 'accepted' | 'to_clarify' | 'rejected' | 'hidden'
export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'transfer_ordered'
export type BookingType = 'none' | 'cost' | 'revenue'

export const INVOICING_MODE_LABELS: Record<InvoicingMode, { title: string; text: string }> = {
  external: {
    title: 'Fakturuje w innym programie',
    text: 'Klient wystawia faktury u siebie (program, aplikacja banku). Biuro pobiera z KSeF jego sprzedaż i zakupy.',
  },
  in_app: {
    title: 'Wystawia w SuperKsięgowej',
    text: 'Klient wystawia faktury w aplikacji. Biuro pobiera z KSeF jego zakupy.',
  },
}

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  new: 'Nowa',
  accepted: 'Zaakceptowana',
  to_clarify: 'Do wyjaśnienia',
  rejected: 'Odrzucona',
  hidden: 'Ukryta',
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Niezapłacona',
  partial: 'Częściowo',
  paid: 'Zapłacona',
  transfer_ordered: 'Przelew zlecony',
}

export const BOOKING_LABELS: Record<BookingType, string> = {
  none: 'Niezaksięgowana',
  cost: 'Koszt',
  revenue: 'Przychód',
}

/**
 * Kategorie KPiR. Klucz zapisujemy w bazie, a numer kolumny jest tylko podpowiedzią
 * dla księgowej — sprawdź go z wzorem KPiR obowiązującym w danym roku.
 */
export interface KpirCategory {
  key: string
  label: string
  column: string
  type: 'cost' | 'revenue'
  vatDeduction?: '100' | '50' | '0'
}

export const KPIR_CATEGORIES: KpirCategory[] = [
  { key: 'sales', label: 'Sprzedaż towarów i usług', column: '7', type: 'revenue' },
  { key: 'other_revenue', label: 'Pozostałe przychody', column: '8', type: 'revenue' },
  { key: 'goods', label: 'Zakup towarów handlowych i materiałów', column: '10', type: 'cost' },
  { key: 'purchase_side_costs', label: 'Koszty uboczne zakupu', column: '11', type: 'cost' },
  { key: 'salaries', label: 'Wynagrodzenia', column: '12', type: 'cost' },
  { key: 'other_expenses', label: 'Pozostałe wydatki', column: '13', type: 'cost' },
  { key: 'car_mixed', label: 'Pojazd mieszany (50% VAT, 75% PIT)', column: '13', type: 'cost', vatDeduction: '50' },
  {
    key: 'car_business',
    label: 'Pojazd wyłącznie firmowy (100% VAT)',
    column: '13',
    type: 'cost',
    vatDeduction: '100',
  },
  { key: 'fixed_asset', label: 'Środek trwały (ewidencja ŚT, nie KPiR)', column: 'ŚT', type: 'cost' },
  { key: 'rnd', label: 'Koszty B+R', column: '16', type: 'cost' },
  { key: 'no_vat_deduction', label: 'Koszt bez odliczenia VAT', column: '13', type: 'cost', vatDeduction: '0' },
  { key: 'not_tax_cost', label: 'Nie stanowi kosztu (tylko VAT)', column: '—', type: 'cost' },
]

export interface InboxInvoice {
  id: string
  company_id: string
  ksef_number: string
  invoice_number: string
  issue_date: string | null
  acquisition_date: string | null
  seller_nip: string | null
  seller_name: string | null
  buyer_nip: string | null
  buyer_identifier_value?: string | null
  buyer_name: string | null
  net_amount: number
  vat_amount: number
  gross_amount: number
  currency: string
  subject_type: 'Subject1' | 'Subject2'
  review_status: ReviewStatus
  payment_status: PaymentStatus
  paid_amount: number | null
  booking_type: BookingType
  kpir_category: string | null
  /** Konto z planu kont (pełna księgowość), skrypt 323 */
  gl_account?: string | null
  booking_date: string | null
  notes: string | null
  source: 'manual' | 'auto'
  has_xml: boolean
  imported_at: string
  /** „Nie znam tej faktury → zapytaj klienta” (skrypt 422) */
  client_question?: string | null
  client_question_at?: string | null
  client_answer?: string | null
  client_answer_known?: boolean | null
  client_answer_at?: string | null
  /** „To nie moja faktura” (skrypt 503) */
  origin?: string | null
  own_check?: 'ask' | 'ours' | null
  not_mine_at?: string | null
  not_mine_by_name?: string | null
  not_mine_reason?: string | null
  not_mine_note?: string | null
  not_mine_confirmed_at?: string | null
}
