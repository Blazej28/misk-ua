import { TEAM_ROLE_LABELS } from '@/lib/team'
// ==================== USER & AUTH ====================

// Globalna rola użytkownika w systemie
export type UserRole = 
  | 'super_admin'           // Właściciel platformy / Super Admin
  | 'accountant_admin'      // Administrator biura księgowego
  | 'accountant'            // Księgowa
  | 'client'                // Klient (właściciel firmy)
  | 'company_owner'         // Legacy - właściciel firmy
  | 'company_admin'         // Legacy - admin firmy
  | 'company_employee'      // Legacy - pracownik firmy

// Role użytkownika w kontekście firmy (uprawnienia w company_users)
export type CompanyUserRole = 
  | 'company_owner'         // Właściciel firmy
  | 'company_admin'         // Administrator
  | 'accountant'            // Księgowa przypisana do firmy
  | 'hr'                    // Kadry (dostęp do modułu HR)
  | 'invoicer'              // Fakturzysta
  | 'document_uploader'     // Dodający dokumenty
  | 'viewer'                // Tylko podgląd
  | 'employee'              // Pracownik: tylko własne dokumenty
  | 'notification_contact'  // Kontakt do powiadomień (WhatsApp/email)

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  accountant_admin: 'Administrator biura',
  accountant: 'Księgowa',
  client: 'Klient',
  company_owner: 'Właściciel firmy',
  company_admin: 'Administrator firmy',
  company_employee: 'Pracownik firmy',
}

// Jedno źródło nazw ról w firmie: lib/team (te same nazwy w Dostępach firmy i w superadminie).
// Stare role spoza listy zostają tylko do wyświetlania istniejących wierszy.
export const COMPANY_USER_ROLE_LABELS: Record<CompanyUserRole, string> = {
  ...TEAM_ROLE_LABELS,
  document_uploader: 'Dodający dokumenty',
  notification_contact: 'Kontakt do powiadomień',
}

export interface User {
  id: string
  email: string
  name: string
  role: UserRole
  phone?: string
  avatar_url?: string
  referred_by_code?: string
  referral_code?: string | null
  /** false = konto nie ma jeszcze dostępu do żadnej firmy (trafia na /join) */
  has_companies?: boolean
  /** Ma rolę księgowej w co najmniej jednej firmie (company_users), nawet gdy konto ma rolę „client”. */
  company_accountant?: boolean
  /** Firmy, w których osoba ma rolę księgowej (company_users). Przełącznik trybu i lista firm w Trybie księgowej. */
  accountant_company_ids?: string[]
  /** Ma w którejś firmie rolę inną niż księgowa (właściciel, administrator, pracownik…). */
  client_companies?: boolean
  /** Ma konto prywatne do rozliczania własnych podatków (bez firmy). */
  has_personal?: boolean
  /** Protokolant: sporządza protokoły odbioru robót dla innej firmy (panel /protokolant) */
  protocol_writer?: boolean
  /** Udziałowiec z dostępem do Panelu inwestora (/inwestor) w co najmniej jednej spółce */
  investor?: boolean
  /** Superadmin w „Widoku jako użytkownik”: kto naprawdę jest zalogowany (konto powyżej to oglądana osoba). */
  preview_by?: { id: string; name: string; email: string } | null
  /** Konto demo („Wypróbuj demo”): nic nie wychodzi na zewnątrz */
  is_demo?: boolean
  created_at: string
  updated_at: string
}

export interface Company {
  id: string
  name: string
  nip: string
  email?: string | null
  phone?: string | null
  regon?: string
  krs?: string
  address?: string
  city?: string
  postal_code?: string
  logo_url?: string
  street?: string
  voivodeship?: string
  /** Forma prawna, patrz lib/tax-forms.ts (LegalForm) */
  legal_form?: string | null
  /** Forma opodatkowania dochodu, patrz lib/tax-forms.ts (CompanyTaxForm); stare rekordy mogą mieć 'vat' / 'kpir' */
  tax_form?: string
  ryczalt_rate?: number | string | null
  /** Forma ewidencji, patrz lib/tax-forms.ts (AccountingRecords) */
  accounting_records?: string | null
  /** Główny kod PKD, np. 43.33.Z */
  pkd_main?: string | null
  /** Ulga IP Box */
  ip_box?: boolean
  vat_payer?: boolean
  status: 'active' | 'inactive' | 'suspended'
  created_at: string
  updated_at: string
  /** Superadmin widzi firmę, choć nie jest jej członkiem (tryb superadmina). */
  superadmin_access?: boolean
  /** Firma demo („Wypróbuj demo”) i jej rodzaj (lib/demo/kinds.ts) */
  is_demo?: boolean
  demo_kind?: string | null
}

export interface CompanyUser {
  id: string
  user_id: string
  company_id: string
  roles: CompanyUserRole[]  // Użytkownik może mieć wiele ról w firmie
  receives_whatsapp_notifications: boolean
  receives_panel_notifications: boolean
  is_primary_contact: boolean
  whatsapp_number?: string
  notification_email?: string
  created_at: string
  updated_at: string
  // Joined data
  user?: User
  company?: Company
}

// ==================== COMPANY PHONES ====================
export interface CompanyPhone {
  id: string
  company_id: string
  phone_number: string
  contact_name?: string
  is_primary: boolean
  receives_whatsapp: boolean
  can_send_documents: boolean
  notes?: string
  created_at: string
  updated_at: string
  // Joined data
  companies?: Company[]
}

// ==================== TAX OBLIGATIONS ====================
// GŁÓWNE ŹRÓDŁO PRAWDY dla wszystkich zobowiązań podatkowych
export type TaxType = 
  | 'VAT' 
  | 'PIT' 
  | 'PIT4'          // PIT-4R: zaliczki od wynagrodzeń pracowników
  | 'CIT' 
  | 'ZUS'           // ZUS pracownicy
  | 'ZUS_SPOLKA'    // ZUS wspólnicy/właściciele
  | 'PPK'           // Pracownicze Plany Kapitałowe
  | 'PPE'           // Pracownicze Programy Emerytalne
  | 'PFRON'         // PFRON
  | 'FEE'           // faktura za księgowość (panel biura)
  | 'OTHER'

export type TaxObligationStatus = 'pending' | 'paid' | 'overdue' | 'partially_paid'

export const TAX_TYPE_LABELS: Record<TaxType, string> = {
  VAT: 'ПДВ',
  PIT: 'Єдиний податок / ПДФО',
  PIT4: 'ПДФО і ВЗ із зарплати',
  CIT: 'Податок на прибуток',
  ZUS: 'ЄСВ',
  ZUS_SPOLKA: 'ЄСВ учасників',
  PPK: 'Інші внески',
  PPE: 'Інші внески',
  PFRON: 'Інші внески',
  FEE: 'Faktura za księgowość',
  OTHER: 'Inne',
}

export const TAX_STATUS_LABELS: Record<TaxObligationStatus, string> = {
  pending: 'Do zapłaty',
  paid: 'Opłacone',
  overdue: 'Po terminie',
  partially_paid: 'Częściowo opłacone',
}

// Główna tabela zobowiązań podatkowych - SOURCE OF TRUTH
export interface TaxObligation {
  id: string
  company_id: string
  month: string // Format: YYYY-MM
  tax_type: TaxType
  amount: number
  due_date: string
  status: TaxObligationStatus
  paid_amount: number
  paid_at?: string
  notes?: string
  approved: boolean
  approved_by?: string
  approved_at?: string
  sent_at?: string | null
  sent_by?: string | null
  account_number?: string | null
  created_at: string
  updated_at: string
  created_by_user_id?: string
  // Joined data
  company?: Company
}

export interface TaxObligationsSummary {
  id: string
  user_id: string
  month: string
  tax_type: TaxType
  total_amount: number
  total_paid: number
  companies_count: number
  companies_paid_count: number
  generated_at: string
}

export interface TaxAggregation {
  tax_type: TaxType
  total_amount: number
  total_paid: number
  pending_amount: number
  companies_count: number
  companies_paid_count: number
  obligations: TaxObligation[]
}

// ==================== INVOICES ====================
export type InvoiceStatus = 
  | 'draft'           // robocza
  | 'issued'          // wystawiona
  | 'sent'            // wysłana
  | 'paid'            // opłacona
  | 'partially_paid'  // częściowo opłacona
  | 'unpaid'          // nieopłacona
  | 'overdue'         // po terminie
  | 'cancelled'       // anulowana
  | 'refunded'        // zwrócona

export type InvoiceType = 
  | 'vat'         // Faktura VAT
  | 'non_vat'     // Faktura bez VAT
  | 'proforma'    // Faktura pro forma
  | 'correction'  // Faktura korekta
  | 'advance'     // Faktura zaliczkowa
  | 'final'       // Faktura końcowa
  | 'receipt'     // Paragon
  | 'other'       // Inny dokument

// Payment status - separate from invoice status
export type PaymentStatus = 
  | 'unpaid'          // nieopłacona
  | 'partially_paid'  // częściowo opłacona
  | 'paid'            // opłacona
  | 'overdue'         // po terminie
  | 'cancelled'       // anulowana
  | 'refunded'        // zwrócona

// Accounting/booking status
export type AccountingStatus = 
  | 'new'                      // nowa, czeka na przetworzenie
  | 'ai_processing'            // przetwarzana przez AI
  | 'ai_recognized'            // rozpoznana przez AI
  | 'needs_review'             // wymaga przeglądu przez księgową
  | 'approved_by_accountant'   // zatwierdzona przez księgową
  | 'booked'                   // zaksięgowana
  | 'rejected'                 // odrzucona
  | 'requires_correction'      // wymaga korekty
  | 'not_booked'               // niezaksięgowana (legacy)

// KSeF integration status
export type KsefStatus = 
  | 'not_applicable'           // nie dotyczy
  | 'draft'                    // robocza
  | 'ready_to_send'            // gotowa do wysłania
  | 'sending'                  // w trakcie wysyłania
  | 'sent_pending'             // wysłana, oczekiwanie na status
  | 'accepted'                 // zaakceptowana przez KSeF
  | 'rejected'                 // odrzucona przez KSeF
  | 'downloaded_from_ksef'     // pobrana z KSeF
  | 'duplicate'                // duplikat
  | 'error'                    // błąd
  | 'offline'                  // wysyłka offline
  | 'sent'                     // wysłana (starsze zapisy)
  | 'not_sent'                 // nie wysłana
  | 'imported'                 // zaimportowana (starsze zapisy)

// Invoice direction (perspective)
export type InvoiceDirection = 'sales' | 'purchase' | 'unknown'

// Invoice source/origin
export type InvoiceSource = 
  | 'manual'                   // ręcznie dodana
  | 'ai'                       // rozpoznana przez AI z pliku
  | 'ocr'                      // z OCR z pliku (PDF/JPG/PNG)
  | 'whatsapp'                 // z WhatsAppa
  | 'ksef'                     // pobrana z KSeF
  | 'upload'                   // z uploadu pliku
  | 'import'                   // z importu XML/CSV
  | 'email'                    // z emaila

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Robocza',
  issued: 'Wystawiona',
  sent: 'Wysłana',
  paid: 'Opłacona',
  partially_paid: 'Częściowo opłacona',
  unpaid: 'Nieopłacona',
  overdue: 'Po terminie',
  cancelled: 'Anulowana',
  refunded: 'Zwrócona',
}

export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
  vat: 'Faktura VAT',
  non_vat: 'Faktura bez VAT',
  proforma: 'Faktura pro forma',
  correction: 'Korekta',
  advance: 'Faktura zaliczkowa',
  final: 'Faktura końcowa',
  receipt: 'Paragon',
  other: 'Inny dokument',
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Nieopłacona',
  partially_paid: 'Częściowo opłacona',
  paid: 'Opłacona',
  overdue: 'Po terminie',
  cancelled: 'Anulowana',
  refunded: 'Zwrócona',
}

export const ACCOUNTING_STATUS_LABELS: Record<AccountingStatus, string> = {
  new: 'Nowa',
  ai_processing: 'Przetwarzana przez AI',
  ai_recognized: 'Rozpoznana przez AI',
  needs_review: 'Do przeglądu',
  approved_by_accountant: 'Zatwierdzona',
  booked: 'Zaksięgowana',
  rejected: 'Odrzucona',
  requires_correction: 'Wymaga korekty',
  not_booked: 'Niezaksięgowana',
}

export const KSEF_STATUS_LABELS: Record<KsefStatus, string> = {
  not_applicable: 'Nie dotyczy',
  draft: 'Robocza',
  ready_to_send: 'Do wysłania',
  sending: 'W trakcie wysyłania',
  sent_pending: 'Wysłana (oczekiwanie)',
  accepted: 'Zaakceptowana',
  rejected: 'Odrzucona',
  downloaded_from_ksef: 'Pobrana z KSeF',
  duplicate: 'Duplikat',
  error: 'Błąd',
  offline: 'Offline',
  sent: 'Wysłana',
  not_sent: 'Nie wysłana',
  imported: 'Zaimportowana',
}

export const INVOICE_DIRECTION_LABELS: Record<InvoiceDirection, string> = {
  sales: 'Sprzedażowa',
  purchase: 'Zakupowa',
  unknown: 'Nieznana',
}

export const INVOICE_SOURCE_LABELS: Record<InvoiceSource, string> = {
  manual: 'Ręczna',
  ai: 'AI (OCR)',
  ocr: 'OCR',
  whatsapp: 'WhatsApp',
  ksef: 'KSeF',
  upload: 'Upload',
  import: 'Import',
  email: 'Email',
}

// Invoice document relationships validation
export interface InvoiceValidation {
  canCreateCorrection: boolean // Can create correction for this invoice
  canCreateFinal: boolean       // Can create final invoice
  canBeCorrected: boolean       // This invoice can be corrected
  canBeUsedAsAdvance: boolean   // Can be used in final invoice
  allowedStatuses: InvoiceStatus[] // Allowed statuses for certain operations
}

export const INVOICE_DOCUMENT_RULES = {
  // Correction: can only be created for issued/sent/paid invoices
  correction: {
    baseTypes: ['vat', 'non_vat'] as InvoiceType[],
    allowedSourceStatuses: ['issued', 'sent', 'paid'] as InvoiceStatus[],
    requiresSourceInvoice: true,
    requiresReason: true,
  },
  // Advance: can be standalone or linked to final
  advance: {
    baseTypes: ['vat', 'non_vat'] as InvoiceType[],
    allowedSourceStatuses: [],
    requiresSourceInvoice: false,
    requiresReason: false,
  },
  // Final: can link multiple advances, should reference them
  final: {
    baseTypes: ['vat', 'non_vat'] as InvoiceType[],
    allowedSourceStatuses: [],
    requiresSourceInvoice: false,
    requiresReason: false,
  },
} as const

export interface Invoice {
  id: string
  company_id: string
  invoice_number: string
  invoice_type: InvoiceType
  status: InvoiceStatus
  contractor_id: string
  contractor?: Contractor
  issue_date: string
  sale_date: string
  due_date: string
  
  // Amounts - keep original field names
  net_amount: number
  vat_amount: number
  gross_amount: number
  currency: string
  
  // Payment tracking
  payment_status?: PaymentStatus
  payment_method?: 'transfer' | 'cash' | 'card' | 'blik' | 'online' | 'other'
  paid_amount?: number
  remaining_amount?: number
  
  // Accounting
  accounting_status?: AccountingStatus
  
  // KSeF integration - expanded fields
  ksef_status?: KsefStatus
  ksef_number?: string
  ksef_reference_number?: string
  ksef_session_id?: string
  ksef_received_at?: string
  ksef_downloaded_at?: string
  ksef_sent_at?: string
  ksef_upo?: string
  ksef_upo_url?: string
  ksef_error?: string
  
  // Direction (sprzedażowa/kosztowa)
  direction?: 'sales' | 'purchase' | 'unknown'
  
  // External ID for duplicate detection
  external_id?: string
  
  // Seller/Buyer/Contractor details for KSeF
  seller_name?: string
  seller_nip?: string
  seller_address?: string
  
  buyer_name?: string
  buyer_nip?: string
  buyer_address?: string
  
  contractor_name?: string
  contractor_nip?: string
  
  // File storage
  xml_url?: string
  original_file_url?: string
  pdf_url?: string
  
  // Raw data for KSeF
  raw_ksef_payload?: Record<string, unknown>
  raw_xml?: string
  parser_version?: string
  parser_warnings?: string[]
  
  // Timestamps
  issued_at?: string
  sent_at?: string
  paid_at?: string
  cancelled_at?: string
  
  // Content
  description?: string
  notes?: string
  internal_notes?: string
  items: InvoiceItem[]
  
  // Relations
  related_document_id?: string
  related_whatsapp_message_id?: string
  
  // Correction invoice (korekta) specific
  correction_reason?: string
  corrected_fields?: string[] // List of fields that were corrected
  corrected_values?: Record<string, { before: unknown, after: unknown }>
  
  // Advance invoice (zaliczka) specific
  advance_invoice_ids?: string[] // Invoice IDs that use this advance
  total_advance_amount?: number // Sum of all advance invoices
  
  // Final invoice (faktura końcowa) specific
  advance_invoice_ids_linked?: string[] // Advance invoices included in this final
  
  // Source tracking - expanded to include ksef
  source?: 'manual' | 'ai' | 'whatsapp' | 'ksef' | 'ocr' | 'email' | 'import' | 'upload'
  
  // Audit
  created_by: string
  created_at: string
  updated_at: string
}

export interface InvoiceItem {
  id: string
  name: string
  description?: string
  quantity: number
  unit: string
  net_price: number
  vat_rate: number
  net_amount: number
  vat_amount: number
  gross_amount: number
  
  // Product reference
  product_id?: string
  sku?: string
  
  // Warehouse
  warehouse_affects_stock?: boolean
  
  // Tax codes
  gtu_code?: string   // GTU_01 - GTU_13
  pkwiu_code?: string // PKWiU classification
}

export interface Contractor {
  id: string
  company_id: string
  name: string
  nip?: string
  regon?: string
  address?: string
  city?: string
  postal_code?: string
  country?: string
  email?: string
  phone?: string
  contact_person?: string
  
  // Defaults
  default_payment_days?: number
  default_currency?: string
  
  // Type flags
  is_customer?: boolean
  is_supplier?: boolean
  
  // Notes
  notes?: string
  
  // Audit
  created_at: string
  updated_at?: string
}

// ==================== INVOICE PAYMENTS ====================
export interface InvoicePayment {
  id: string
  invoice_id: string
  company_id: string
  amount: number
  payment_date: string
  payment_method: 'transfer' | 'cash' | 'card' | 'blik' | 'online' | 'other'
  note?: string
  attachment_url?: string // URL to payment proof/receipt
  created_by: string
  created_at: string
  updated_at?: string
}

// ==================== DOCUMENTS ====================
export type DocumentStatus = 
  | 'received'              // odebrany (z WhatsApp lub upload)
  | 'ai_processing'         // przetwarzany przez AI
  | 'ai_recognized'         // rozpoznany przez AI
  | 'needs_description'     // wymaga opisu
  | 'unreadable'            // nieczytelny
  | 'needs_approval'        // wymaga zatwierdzenia
  | 'approved'              // zatwierdzony
  | 'rejected'              // odrzucony
  | 'booked'                // zaksięgowany

export type DocumentType = 
  | 'sales_invoice'         // faktura sprzedaży
  | 'cost_invoice'          // faktura kosztowa
  | 'receipt'               // paragon
  | 'cash_report'           // raport z kasy fiskalnej (sprzedaż z kasy)
  | 'zus_transfer'          // potwierdzenie przelewu ZUS
  | 'tax_transfer'          // potwierdzenie przelewu podatku
  | 'bank_statement'        // wyciąg bankowy
  | 'contract'              // umowa
  | 'protocol'              // protokół wykonanych prac (podstawa faktury sprzedaży)
  | 'payroll'               // lista płac
  | 'unreadable'            // nieczytelny
  | 'non_accounting'        // nieksięgowy
  | 'other'                 // inny

export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  received: 'Odebrany',
  ai_processing: 'Przetwarzanie AI',
  ai_recognized: 'Rozpoznany',
  needs_description: 'Wymaga opisu',
  unreadable: 'Nieczytelny',
  needs_approval: 'Do zatwierdzenia',
  approved: 'Zatwierdzony',
  rejected: 'Odrzucony',
  booked: 'Zaksięgowany',
}

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  sales_invoice: 'Faktura sprzedaży',
  cost_invoice: 'Faktura kosztowa',
  receipt: 'Paragon',
  cash_report: 'Raport z kasy fiskalnej',
  zus_transfer: 'Przelew ZUS',
  tax_transfer: 'Przelew podatku',
  bank_statement: 'Wyciąg bankowy',
  contract: 'Umowa',
  protocol: 'Protokół',
  payroll: 'Lista płac',
  unreadable: 'Nieczytelny',
  non_accounting: 'Nieksięgowy',
  other: 'Inny',
}

export interface Document {
  id: string
  company_id: string
  document_type: DocumentType
  status: DocumentStatus
  file_url: string
  file_name: string
  month: string // format: "2026-05"
  
  // Relationships
  related_invoice_id?: string // Reference to Invoice if this is a sales_invoice
  
  // AI extracted data
  ai_invoice_number?: string
  ai_issue_date?: string
  ai_sale_date?: string
  ai_contractor_nip?: string
  ai_contractor_name?: string
  ai_net_amount?: number
  ai_vat_amount?: number
  ai_gross_amount?: number
  ai_currency?: string
  ai_category?: string
  ai_confidence?: number
  
  uploaded_by: string
  approved_by?: string
  approved_at?: string
  created_at: string
  updated_at: string
}

// ==================== MONTHLY ACCOUNTING ====================
// Status miesiąca - NIE przechowuje kwot podatków (to jest w TaxObligation)
export type MonthStatus = 
  | 'waiting_documents'     // Czekamy na dokumenty
  | 'incomplete'            // Dokumenty niekompletne
  | 'complete'              // Dokumenty kompletne
  | 'checking'              // W trakcie sprawdzania
  | 'needs_clarification'   // Wymaga wyjaśnienia
  | 'ready_for_approval'    // Gotowe do zatwierdzenia
  | 'settlement_ready'      // Rozliczenie gotowe
  | 'client_notified'       // Klient poinformowany
  | 'closed'                // Miesiąc zamknięty

export const MONTH_STATUS_LABELS: Record<MonthStatus, string> = {
  waiting_documents: 'Czekamy na dokumenty',
  incomplete: 'Niekompletne',
  complete: 'Dokumenty kompletne',
  checking: 'W trakcie sprawdzania',
  needs_clarification: 'Wymaga wyjaśnienia',
  ready_for_approval: 'Do zatwierdzenia',
  settlement_ready: 'Rozliczenie gotowe',
  client_notified: 'Klient poinformowany',
  closed: 'Zamknięty',
}

export interface MonthlyAccountingPeriod {
  id: string
  company_id: string
  month: string // format: "2026-05"
  status: MonthStatus
  
  // Documents counts
  received_documents: number
  missing_documents: number
  
  // Status flags (kwoty są w TaxObligation)
  documents_confirmed: boolean
  documents_confirmed_at?: string
  documents_confirmed_by?: string
  
  notes?: string
  assigned_accountant_id?: string
  
  created_at: string
  updated_at: string
}

// ==================== APPROVALS ====================
export type ApprovalStatus = 
  | 'new'                   // nowe
  | 'in_progress'           // w trakcie
  | 'needs_data'            // wymaga danych
  | 'approved'              // zatwierdzone
  | 'rejected'              // odrzucone
  | 'closed'                // zamknięte

export type ApprovalType = 
  | 'document'              // dokument do zatwierdzenia
  | 'draft_invoice'         // faktura robocza
  | 'client_question'       // pytanie klienta
  | 'unreadable_document'   // nieczytelny dokument
  | 'tax_matter'            // sprawa podatkowa
  | 'ai_handoff'            // przekazane przez AI

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  new: 'Nowe',
  in_progress: 'W trakcie',
  needs_data: 'Wymaga danych',
  approved: 'Zatwierdzone',
  rejected: 'Odrzucone',
  closed: 'Zamknięte',
}

export interface Approval {
  id: string
  company_id: string
  approval_type: ApprovalType
  status: ApprovalStatus
  priority: 'low' | 'medium' | 'high' | 'urgent'
  
  title: string
  description?: string
  
  related_document_id?: string
  related_invoice_id?: string
  related_message_id?: string
  
  user_id: string // kto zgłosił
  user?: User
  
  suggested_action?: string
  
  assigned_to?: string
  resolved_by?: string
  resolved_at?: string
  
  created_at: string
  updated_at: string
}

// ==================== WHATSAPP MESSAGES ====================
// JEDNA DEFINICJA - zgodna z tabelą whatsapp_messages w bazie
export type MessageDirection = 'incoming' | 'outgoing'
export type WhatsAppMessageStatus = 'received' | 'sent' | 'delivered' | 'read' | 'failed'

export interface WhatsAppMessage {
  id: string
  message_sid?: string
  conversation_id?: string
  from_number: string
  to_number: string
  body?: string
  media_url?: string
  media_content_type?: string
  stored_file_url?: string
  file_name?: string
  num_media: number
  direction: MessageDirection
  status: WhatsAppMessageStatus
  user_id?: string
  user_phone?: string
  user_name?: string
  company_id?: string
  company_name?: string
  ai_intent?: string
  ai_response?: string
  ai_confidence?: number
  needs_human: boolean
  human_handled?: boolean
  processed: boolean
  // wyniki analizy AI zapisywane przy wiadomości (Centrum AI)
  ai_document_class?: string | null
  ai_analysis_status?: string | null
  answer_source?: string | null
  detected_intent?: string | null
  created_at: string
  updated_at?: string
}

// ==================== AI TASKS ====================
export type AITaskStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type AITaskType = 
  | 'document_recognition'
  | 'voice_transcription'
  | 'intent_recognition'
  | 'invoice_preparation'
  | 'response_generation'

export interface AITask {
  id: string
  task_type: AITaskType
  status: AITaskStatus
  
  input_data: Record<string, unknown>
  output_data?: Record<string, unknown>
  error_message?: string
  
  related_document_id?: string
  related_message_id?: string
  
  created_at: string
  completed_at?: string
}

// ==================== AI DOCUMENT ANALYSIS ====================
export type AIDocumentClass = 'invoice' | 'receipt' | 'contract' | 'bank_statement' | 'payroll' | 'other'
export type AIAnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type AIAnalysisType = 'classification' | 'extraction' | 'ocr'

export const AI_DOCUMENT_CLASS_LABELS: Record<AIDocumentClass, string> = {
  invoice: 'Faktura VAT',
  receipt: 'Paragon',
  contract: 'Umowa',
  bank_statement: 'Wyciąg bankowy',
  payroll: 'Lista płac',
  other: 'Inny dokument',
}

export interface AIDocumentAnalysis {
  id: string
  whatsapp_message_id?: string
  document_id?: string
  analysis_type: AIAnalysisType
  document_class?: AIDocumentClass
  confidence?: number
  extracted_data?: {
    vendor_name?: string
    vendor_nip?: string
    invoice_number?: string
    invoice_date?: string
    due_date?: string
    net_amount?: number
    vat_amount?: number
    gross_amount?: number
    currency?: string
    items?: {
      description: string
      quantity?: number
      unit_price?: number
      vat_rate?: string
      amount?: number
    }[]
    [key: string]: unknown
  }
  ocr_text?: string
  processing_status: AIAnalysisStatus
  error_message?: string
  created_at: string
  completed_at?: string
}

// ==================== NOTIFICATIONS ====================
export type NotificationType = 
  | 'document_uploaded'
  | 'document_approved'
  | 'invoice_issued'
  | 'tax_approved'
  | 'month_closed'
  | 'missing_documents'
  | 'client_question'
  | 'ai_handoff'

export interface Notification {
  id: string
  user_id: string
  company_id?: string
  
  notification_type: NotificationType
  title: string
  message: string
  
  read: boolean
  read_at?: string
  
  action_url?: string
  
  created_at: string
}

// ==================== CONVERSATIONS ====================
export type ConversationStatus = 'active' | 'archived' | 'resolved'

export interface Conversation {
  id: string
  company_id?: string
  contact_phone: string
  contact_name?: string
  last_message_at: string
  last_message_preview?: string
  unread_count: number
  status: ConversationStatus
  assigned_to_user_id?: string
  created_at: string
  updated_at: string
  // Joined data
  company?: Company
  messages?: WhatsAppMessage[]
}

// ==================== MESSAGE TEMPLATES ====================
export type MessageTemplateCategory = 'missing_docs' | 'reminder' | 'greeting' | 'thank_you' | 'custom'

export interface MessageTemplate {
  id: string
  name: string
  body: string
  category: MessageTemplateCategory
  variables?: string[]
  is_active: boolean
  created_by_user_id?: string
  created_at: string
  updated_at: string
}

// ==================== ACTIVITY LOG ====================
export type ActivityAction = 
  | 'invoice_created'
  | 'create_invoice_draft_from_whatsapp'
  | 'invoice_updated'
  | 'invoice_issued'
  | 'document_uploaded'
  | 'document_approved'
  | 'document_rejected'
  | 'month_status_changed'
  | 'user_added'
  | 'user_removed'
  | 'permission_changed'
  | 'tax_approved'
  | 'message_sent'
  | 'message_received'

export interface ActivityLog {
  id: string
  company_id: string
  user_id: string
  user?: User
  
  action: ActivityAction
  description: string
  
  related_entity_type?: string
  related_entity_id?: string
  
  metadata?: Record<string, unknown>
  
  created_at: string
}

// ==================== MISSING DOCUMENTS ====================
export type MissingDocumentType = 
  | 'sales_invoice'
  | 'cost_invoice'
  | 'zus_transfer'
  | 'tax_transfer'
  | 'description'
  | 'contractor_data'
  | 'documents_confirmation'

export interface MissingDocument {
  id: string
  company_id: string
  month: string
  missing_type: MissingDocumentType
  description: string
  resolved: boolean
  resolved_at?: string
  created_at: string
}

// ==================== NOTIFICATION HISTORY ====================
export type NotificationChannel = 'whatsapp' | 'panel' | 'both'
export type NotificationHistoryStatus = 'sent' | 'delivered' | 'read' | 'resolved' | 'failed'

export interface NotificationHistory {
  id: string
  company_id: string
  sent_by_user_id: string
  sent_to_user_id?: string
  month: string
  missing_documents: MissingDocument[]
  channel: NotificationChannel
  whatsapp_message_sid?: string
  status: NotificationHistoryStatus
  created_at: string
  read_at?: string
  resolved_at?: string
}

// ==================== CLIENT NOTIFICATIONS (Panel) ====================
export type ClientNotificationType = 'missing_documents' | 'document_received' | 'reminder' | 'system' | 'retention_reminder' | 'bank_uncovered' | 'tax_due' | 'tax_missing_info' | 'policy_reminder' | 'payment_due' | 'contract_reminder' | 'medical_reminder'
export type ClientNotificationStatus = 'unread' | 'read' | 'resolved' | 'forwarded'

export interface ClientNotification {
  id: string
  company_id: string
  user_id?: string
  assigned_to?: string // Kto ma dostęp do tego powiadomienia
  title: string
  body: string
  type: ClientNotificationType
  status: ClientNotificationStatus
  metadata?: {
    month?: string
    missing_documents?: MissingDocument[]
    notification_history_id?: string
    [key: string]: unknown
  }
  notification_history_id?: string
  // Forwarding fields
  forwarded_to?: string // Do kogo zostało przesłane
  forwarded_at?: string // Kiedy zostało przesłane
  forwarded_by?: string // Kto je przesłał
  created_at: string
  read_at?: string
}

// ==================== REFERRAL CODES ====================
export interface AccountantReferralCode {
  id: string
  code: string
  accountant_user_id: string
  name: string
  is_active: boolean
  uses_count: number
  created_at: string
  updated_at: string
}

// ==================== INTENT PATTERNS ====================
export type IntentType = 
  | 'ask_zus_due'
  | 'ask_vat_due'
  | 'ask_pit_due'
  | 'ask_cit_due'
  | 'ask_ppe_due'
  | 'ask_ppk_due'
  | 'ask_pfron_due'
  | 'ask_all_taxes_due'
  | 'upload_document'
  | 'create_invoice'
  | 'greeting'
  | 'help'
  | 'unknown'

export interface IntentPattern {
  id: string
  intent_type: IntentType
  pattern: string
  pattern_type: 'keyword' | 'phrase' | 'regex'
  priority: number
  is_active: boolean
  created_at: string
  updated_at: string
}

// ==================== JDG MVP - ACCOUNTING PROFILE ====================
export type TaxationForm =
  | 'skala'
  | 'liniowy'
  | 'ryczalt'
  | 'karta_podatkowa'
  | 'cit_19'
  | 'cit_9'
  | 'estonski_cit'
  | 'kpir'
  | 'other'
  | 'not_set'
export type VatStatus = 'no_vat' | 'vat_active' | 'vat_exempt'
export type BusinessType = 'services' | 'trade' | 'mixed' | 'other'

export const TAXATION_FORM_LABELS: Record<TaxationForm, string> = {
  skala: 'Skala podatkowa (12% / 32%)',
  liniowy: 'Podatek liniowy 19%',
  ryczalt: 'Ryczałt od przychodów ewidencjonowanych',
  karta_podatkowa: 'Karta podatkowa (tylko kontynuacja)',
  cit_19: 'CIT 19%',
  cit_9: 'CIT 9% (mały podatnik)',
  estonski_cit: 'Estoński CIT',
  kpir: 'KPiR, forma nieokreślona (stara wartość)',
  other: 'Inna forma',
  not_set: 'Nie ustawiono',
}

export const VAT_STATUS_LABELS: Record<VatStatus, string> = {
  no_vat: 'Nie-VATowiec',
  vat_active: 'Czynny VAT',
  vat_exempt: 'Zwolniony z VAT',
}

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  services: 'Usługi',
  trade: 'Handel',
  mixed: 'Mieszana',
  other: 'Inna',
}

export interface AccountingProfile {
  id: string
  company_id: string
  taxation_form: TaxationForm
  vat_status: VatStatus
  business_type: BusinessType
  has_leasing: boolean
  has_car: boolean
  has_company_phone: boolean
  has_foreign_subscriptions: boolean
  has_insurance_policies: boolean
  accountant_notes?: string
  created_at: string
  updated_at: string
}

// ==================== JDG MVP - MONTHLY CHECKLIST ====================
export type JDGMonthStatus = 
  | 'dokumenty_niekompletne'
  | 'oczekuje_na_klienta'
  | 'dokumenty_przyjete'
  | 'gotowe_do_ksiegowania'
  | 'w_trakcie_ksiegowania'
  | 'rozliczenie_gotowe'
  | 'podatki_do_zaplaty'
  | 'miesiac_zamkniety'

export const JDG_MONTH_STATUS_LABELS: Record<JDGMonthStatus, string> = {
  dokumenty_niekompletne: 'Dokumenty niekompletne',
  oczekuje_na_klienta: 'Oczekuje na klienta',
  dokumenty_przyjete: 'Dokumenty przyjęte',
  gotowe_do_ksiegowania: 'Gotowe do księgowania',
  w_trakcie_ksiegowania: 'W trakcie księgowania',
  rozliczenie_gotowe: 'Rozliczenie gotowe',
  podatki_do_zaplaty: 'Podatki do zapłaty',
  miesiac_zamkniety: 'Miesiąc zamknięty',
}

export interface MonthlyChecklist {
  id: string
  company_id: string
  month: string // Format: YYYY-MM
  month_status: JDGMonthStatus
  client_confirmed_complete: boolean
  client_confirmed_at?: string
  client_confirmed_by?: string
  detected_missing_items: string[] // JSON array of missing item descriptions
  accountant_notes?: string
  created_at: string
  updated_at: string
}

// ==================== JDG MVP - CHECKLIST ITEMS ====================
export type ChecklistItemStatus = 
  | 'expected'
  | 'added'
  | 'missing'
  | 'not_applicable'
  | 'to_clarify'
  | 'approved'

export type ChecklistCategory = 
  | 'sales_invoices'
  | 'cost_invoices'
  | 'bank_documents'
  | 'zus'
  | 'taxes'
  | 'leasing'
  | 'phone'
  | 'car'
  | 'subscriptions'
  | 'insurance'
  | 'other'

export const CHECKLIST_ITEM_STATUS_LABELS: Record<ChecklistItemStatus, string> = {
  expected: 'Oczekiwane',
  added: 'Dodane',
  missing: 'Brakuje',
  not_applicable: 'Nie dotyczy',
  to_clarify: 'Do wyjaśnienia',
  approved: 'Zatwierdzone',
}

export const CHECKLIST_CATEGORY_LABELS: Record<ChecklistCategory, string> = {
  sales_invoices: 'Faktury sprzedaży',
  cost_invoices: 'Faktury kosztowe',
  bank_documents: 'Dokumenty bankowe',
  zus: 'ZUS',
  taxes: 'Podatki',
  leasing: 'Leasing',
  phone: 'Telefon firmowy',
  car: 'Samochód firmowy',
  subscriptions: 'Subskrypcje zagraniczne',
  insurance: 'Ubezpieczenia',
  other: 'Inne',
}

export interface ChecklistItem {
  id: string
  checklist_id: string
  category: ChecklistCategory
  name: string
  status: ChecklistItemStatus
  auto_generated: boolean
  document_id?: string
  notes?: string
  created_at: string
  updated_at: string
}

// ==================== JDG MVP - FAQ PATTERNS ====================
export type FAQCategory = 'zus' | 'taxes' | 'costs' | 'leasing' | 'vat' | 'general'

export const FAQ_CATEGORY_LABELS: Record<FAQCategory, string> = {
  zus: 'ZUS',
  taxes: 'Podatki',
  costs: 'Koszty',
  leasing: 'Leasing',
  vat: 'VAT',
  general: 'Ogólne',
}

export interface FAQPattern {
  id: string
  intent_key: string
  display_name: string
  sample_questions: string[]
  answer_template?: string
  requires_accountant_approval: boolean
  category: FAQCategory
  is_active: boolean
  created_at: string
  updated_at: string
}

// ==================== AI INTERACTIONS & ANALYTICS ====================

// Status odpowiedzi AI
export type AIResponseStatus = 
  | 'draft_generated'           // AI przygotowało projekt odpowiedzi
  | 'pending_accountant_approval' // AI nie było wystarczająco pewne i czeka na księgową
  | 'approved_by_accountant'    // księgowa zaakceptowała odpowiedź bez zmian
  | 'edited_by_accountant'      // księgowa zmieniła odpowiedź przed wysłaniem
  | 'rejected_by_accountant'    // księgowa odrzuciła odpowiedź AI
  | 'marked_good_by_accountant' // księgowa oznaczyła jako dobre (do nauki AI)
  | 'marked_wrong_by_accountant' // księgowa oznaczyła jako błędne (do nauki AI)
  | 'auto_sent'                 // AI odpowiedziało automatycznie, bo confidence było powyżej progu
  | 'sent_to_client'            // wysłano do klienta
  | 'client_confirmed'          // klient potwierdził, że odpowiedź jest pomocna
  | 'client_questioned'         // klient zakwestionował odpowiedź
  | 'unresolved'                // sprawa nie została zakończona

// Źródło odpowiedzi
export type AIAnswerSource = 
  | 'ai_auto'                   // AI odpowiedziało automatycznie
  | 'accountant_approved'       // księgowa zatwierdziła bez zmian
  | 'accountant_edited'         // księgowa poprawiła odpowiedź
  | 'accountant_manual'         // księgowa napisała własną odpowiedź

// Feedback księgowej
export type AccountantFeedbackType = 
  | 'approved'                  // zatwierdzono
  | 'edited'                    // poprawiono
  | 'rejected'                  // odrzucono
  | 'marked_wrong'              // oznaczono jako błędne
  | 'marked_good'               // oznaczono jako dobre

// Feedback klienta (automatyczna heurystyka)
export type ClientFeedbackType = 
  | 'confirmed'                 // dziękuję, ok, rozumiem, super, jasne
  | 'questioned'                // nie rozumiem, to się nie zgadza, dlaczego, ale, chyba źle

export const AI_RESPONSE_STATUS_LABELS: Record<AIResponseStatus, string> = {
  draft_generated: 'Wersja robocza',
  pending_accountant_approval: 'Czeka na księgową',
  approved_by_accountant: 'Zatwierdzone przez księgową',
  edited_by_accountant: 'Poprawione przez księgową',
  rejected_by_accountant: 'Odrzucone przez księgową',
  marked_good_by_accountant: 'Oznaczone jako dobre',
  marked_wrong_by_accountant: 'Oznaczone jako błędne',
  auto_sent: 'Wysłane automatycznie',
  sent_to_client: 'Wysłane do klienta',
  client_confirmed: 'Potwierdzone przez klienta',
  client_questioned: 'Zakwestionowane przez klienta',
  unresolved: 'Nierozwiązane',
}

export const AI_ANSWER_SOURCE_LABELS: Record<AIAnswerSource, string> = {
  ai_auto: 'AI automatycznie',
  accountant_approved: 'Księgowa zatwierdziła',
  accountant_edited: 'Księgowa poprawiła',
  accountant_manual: 'Księgowa ręcznie',
}

export const ACCOUNTANT_FEEDBACK_LABELS: Record<AccountantFeedbackType, string> = {
  approved: 'Zatwierdzone',
  edited: 'Poprawione',
  rejected: 'Odrzucone',
  marked_wrong: 'Oznaczone jako błędne',
  marked_good: 'Oznaczone jako dobre',
}

// Interakcja AI - główna tabela do zbierania statystyk
export interface AIInteraction {
  id: string
  company_id?: string
  customer_user_id?: string
  accountant_user_id?: string
  conversation_id?: string
  message_id?: string
  
  // Wiadomość klienta
  customer_message: string
  
  // Rozpoznanie intencji
  detected_intent?: string
  confidence: number
  
  // Odpowiedzi
  ai_draft_answer?: string
  final_answer_sent?: string
  
  // Źródło i status
  answer_source?: AIAnswerSource
  status: AIResponseStatus
  
  // Feedback
  accountant_feedback?: AccountantFeedbackType
  accountant_feedback_note?: string
  client_feedback?: ClientFeedbackType
  
  // Czas odpowiedzi
  response_time_ms?: number
  
  created_at: string
  updated_at?: string
}

// Statystyki fraz/słów klientów
export interface AIPhraseStats {
  id: string
  phrase: string
  normalized_phrase: string
  count: number
  company_count: number
  user_count: number
  related_intents: string[] // JSON array
  trend: 'rising' | 'falling' | 'stable'
  last_used_at: string
  created_at: string
  updated_at?: string
}

// Rozszerzone wzorce intencji AI
export interface AIIntentPattern {
  id: string
  intent_key: string
  name: string
  description?: string
  keywords: string[] // JSON array
  example_phrases: string[] // JSON array
  action_key?: string
  priority: number
  is_active: boolean
  
  // Statystyki
  usage_count: number
  avg_confidence: number
  success_rate: number
  wrong_classification_count: number
  last_used_at?: string
  
  created_at: string
  updated_at: string
}

// Ustawienia AI
export interface AISettings {
  id: string
  key: string
  value: string
  description?: string
  updated_at: string
  updated_by?: string
}

// Stałe kluczy ustawień AI
export const AI_SETTINGS_KEYS = {
  AUTO_REPLY_CONFIDENCE_THRESHOLD: 'ai_auto_reply_confidence_threshold',
  MAX_RESPONSE_TIME_MS: 'ai_max_response_time_ms',
  ENABLE_AUTO_REPLY: 'ai_enable_auto_reply',
  DEFAULT_INTENT: 'ai_default_intent',
} as const

// Domyślne wartości ustawień AI
export const AI_SETTINGS_DEFAULTS = {
  [AI_SETTINGS_KEYS.AUTO_REPLY_CONFIDENCE_THRESHOLD]: '70',
  [AI_SETTINGS_KEYS.MAX_RESPONSE_TIME_MS]: '5000',
  [AI_SETTINGS_KEYS.ENABLE_AUTO_REPLY]: 'true',
  [AI_SETTINGS_KEYS.DEFAULT_INTENT]: 'unknown_intent',
} as const

// Słowa do ignorowania w analizie fraz
export const AI_STOP_WORDS = [
  'i', 'że', 'czy', 'mam', 'jest', 'do', 'na', 'w', 'się', 'mi',
  'ale', 'to', 'nie', 'co', 'jak', 'tak', 'jeszcze', 'już', 'tylko',
  'bo', 'z', 'za', 'od', 'po', 'przy', 'bez', 'dla', 'przez', 'o',
  'a', 'ten', 'ta', 'te', 'ten', 'tej', 'tego', 'tym', 'tych',
] as const

// Słowa kluczowe do śledzenia w analizie fraz
export const AI_TRACKED_KEYWORDS = [
  'ZUS', 'VAT', 'PIT', 'CIT', 'podatek', 'do zapłaty', 'faktura', 'koszt',
  'leasing', 'samochód', 'paliwo', 'polisa', 'ubezpieczenie', 'ChatGPT',
  'subskrypcja', 'dokumenty', 'brakuje', 'termin', 'przelew', 'potwierdzenie',
  'ryczałt', 'KPiR', 'amortyzacja', 'rata', 'kredyt', 'konto', 'bank',
] as const

// Typy statystyk AI Dashboard
export interface AIDashboardStats {
  totalMessages: number
  aiResponses: number
  accountantResponses: number
  autoSentResponses: number
  pendingApproval: number
  editedByAccountant: number
  avgConfidence: number
  aiSuccessRate: number
  topIntent: string
  unknownIntentCount: number
  
  // Trendy (w porównaniu do poprzedniego okresu)
  trends?: {
    messages: number // procent zmiany
    aiSuccessRate: number
    avgConfidence: number
  }
}

// Filtry dla statystyk AI
export interface AIStatsFilters {
  dateRange: 'today' | '7days' | '30days' | '90days' | 'all'
  companyId?: string
  accountantId?: string
  intentType?: string
  status?: AIResponseStatus
  channel?: 'whatsapp' | 'panel' | 'email'
}

// Najczęstsze pytanie klienta
export interface AIFrequentQuestion {
  question: string
  count: number
  relatedIntent?: string
  avgConfidence: number
  autoSentCount: number
  accountantRequiredCount: number
  editedCount: number
  lastOccurrence: string
}

// Odpowiedź wymagająca poprawy
export interface AIResponseToImprove {
  id: string
  date: string
  companyName?: string
  customerMessage: string
  detectedIntent?: string
  confidence: number
  aiDraftAnswer?: string
  finalAnswer?: string
  status: AIResponseStatus
  accountantFeedback?: AccountantFeedbackType
}

// ==================== PRODUCTS & SERVICES ====================
export type ProductType = 'product' | 'service'

export interface Product {
  id: string
  company_id: string
  name: string
  description?: string
  type: ProductType
  unit: string
  net_price: number
  vat_rate: number
  currency: string
  sku?: string
  ean?: string
  gtu_code?: string
  pkwiu_code?: string
  is_stock_tracked: boolean
  stock_quantity: number
  min_stock_quantity: number
  purchase_price: number
  is_active: boolean
  created_at: string
  updated_at?: string
}

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  product: 'Produkt',
  service: 'Usługa',
}

// ==================== WAREHOUSE & STOCK ====================
export type StockMovementType = 'in' | 'out' | 'correction' | 'inventory'
export type SourceDocumentType = 'invoice' | 'purchase_order' | 'manual'

export interface Warehouse {
  id: string
  company_id: string
  name: string
  is_default: boolean
  created_at: string
  updated_at?: string
}

export interface StockMovement {
  id: string
  company_id: string
  warehouse_id: string
  product_id: string
  source_document_type: SourceDocumentType
  source_document_id?: string
  movement_type: StockMovementType
  quantity_change: number
  quantity_before: number
  quantity_after: number
  note?: string
  created_by: string
  created_at: string
}

export const STOCK_MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  in: 'Przyjęcie',
  out: 'Wydanie',
  correction: 'Korekta',
  inventory: 'Inwentaryzacja',
}

export const SOURCE_DOCUMENT_TYPE_LABELS: Record<SourceDocumentType, string> = {
  invoice: 'Faktura sprzedaży',
  purchase_order: 'Zamówienie',
  manual: 'Ręcznie',
}

// ==================== INSURANCE POLICIES ====================
export type InsurancePolicyType =
  | 'oc_auto'           // OC samochód
  | 'ac_auto'           // AC/Autocasco
  | 'oc_firm'           // OC firmy / działalności
  | 'life'              // Na życie
  | 'property'          // Majątkowe / nieruchomość
  | 'health'            // Zdrowotne
  | 'other'             // Inne

export type InsurancePolicyStatus =
  | 'active'            // Aktywna
  | 'expiring_soon'     // Wygasa w ciągu 30 dni
  | 'expired'           // Wygasła
  | 'cancelled'         // Anulowana

export const INSURANCE_POLICY_TYPE_LABELS: Record<InsurancePolicyType, string> = {
  oc_auto: 'OC Samochód',
  ac_auto: 'AC/Autocasco',
  oc_firm: 'OC Firmy',
  life: 'Na życie',
  property: 'Majątkowe',
  health: 'Zdrowotne',
  other: 'Inne',
}

export const INSURANCE_POLICY_STATUS_LABELS: Record<InsurancePolicyStatus, string> = {
  active: 'Aktywna',
  expiring_soon: 'Wygasa wkrótce',
  expired: 'Wygasła',
  cancelled: 'Anulowana',
}

export interface InsurancePolicy {
  id: string
  company_id: string
  policy_number: string           // Numer polisy
  policy_type: InsurancePolicyType
  status: InsurancePolicyStatus
  insurer_name: string            // Nazwa towarzystwa ubezpieczeniowego (np. PZU, ERGO Hestia)
  insured_object?: string         // Przedmiot ubezpieczenia (np. nr rejestracyjny auta, adres nieruchomości)
  vehicle_id?: string | null      // Auto z modułu Pojazdy (koszt polisy liczy się w kosztach auta)
  start_date: string              // Data początku polisy (YYYY-MM-DD)
  end_date: string                // Data końca polisy / wygaśnięcia (YYYY-MM-DD)
  premium_amount: number          // Składka roczna (brutto)
  premium_frequency: 'monthly' | 'quarterly' | 'annual' | 'one_time'  // Częstotliwość płatności
  next_payment_date?: string      // Data następnej płatności (YYYY-MM-DD)
  next_payment_amount?: number    // Kwota następnej raty
  agent_name?: string             // Imię i nazwisko agenta
  agent_phone?: string            // Telefon do agenta
  agent_email?: string            // Email do agenta
  document_url?: string           // URL do pliku polisy (PDF)
  notes?: string                  // Notatki
  reminders_enabled?: boolean     // Przypomnienia 30 i 7 dni przed końcem
  reminder_month_sent_at?: string | null
  reminder_week_sent_at?: string | null
  document_name?: string | null
  payment_confirmation_url?: string | null   // Potwierdzenie płatności składki (plik)
  payment_confirmation_name?: string | null
  /** Inne dokumenty z „Moje dokumenty” przypięte do polisy (OWU, IPID, klauzule, aneksy) */
  linked_documents?: { id: string; name: string; url: string | null }[]
  payment_confirmed_at?: string | null
  payment_due_date?: string | null          // Do kiedy dołączyć potwierdzenie („dołączę później”)
  payment_reminder_sent_on?: string | null
  source: 'manual' | 'whatsapp' | 'upload' | 'ai'  // Skąd pochodzi wpis
  created_by?: string
  created_at: string
  updated_at: string
}

// ==================== KSEF IMPORTED INVOICES ====================

export type KsefImportedInvoiceStatus = 'imported' | 'processed' | 'exported'
export type KsefInvoiceSubjectType = 'Subject1' | 'Subject2' | 'Subject3' | 'SubjectAuthorized' // Subject1 = sprzedaż, Subject2 = zakupy, Subject3 = podmiot inny, SubjectAuthorized = podmiot upoważniony

export interface KsefImportedInvoice {
  id: string
  /** Wystawca jest też w Kadrach (lib/hr/person-overlap) – tylko na liście Zakupów */
  person_warning?: { id: string; person: string; contract: string | null; strength: 'sure' | 'likely'; kinds: string[] } | null
  company_id: string
  ksef_number: string // Numer referencyjny KSeF - UNIQUE
  invoice_number: string // Numer faktury wystawcy
  approval_status?: string | null // ścieżka akceptacji: pending | approved | rejected
  approval_step?: number | null
  payment_status?: string | null // unpaid | partial | paid
  payment_method?: string | null // cash | card | mobile | user (ręcznie) — sposób zapłaty z faktury
  refund_status?: string | null // to_refund | no_statement | refunded — karta bez pokrycia na wyciągu
  refund_to?: string | null // komu zwrócić: u:<id użytkownika> | e:/w:<id pracownika z Kadr> | p:<osoba tylko do zwrotów>; brak = osoba, która przesłała
  refunded_at?: string | null // dzień oznaczenia „Zwrócono”
  /** Prywatny zakup z pieniędzy firmy: owed = osoba ma oddać firmie, settled = oddała; brak = zwykły zakup */
  private_status?: 'owed' | 'settled' | null
  private_by?: string | null // czyj zakup (klucz jak refund_to: u:/e:/w:/p:)
  private_settled_at?: string | null // dzień rozliczenia
  origin?: string | null // ksef | photo — faktura / paragon dodany zdjęciem (poza KSeF)
  submitted_by?: string | null // kto dodał (zdjęcie / mail); brak = pobrana z KSeF
  email_source?: boolean // tylko w odpowiedzi listy: faktura przyszła mailem na adres firmy
  project_ai?: boolean | null // projekt zaproponowało AI (zdjęcie)
  description_status?: string | null // to_describe = od pracownika, czeka na opis fakturzystki
  /** Krótki opis, co sprzedał dostawca (kolumna „Opis dostawcy”; liczony w API listy) */
  supplier_desc?: string | null
  due_date?: string | null // Termin płatności (z XML KSeF albo wpisany ręcznie)
  paid_amount?: number | null
  /** Część rozliczona kompensatą / potrąceniem (wliczona w paid_amount) */
  offset_amount?: number | null
  offset_date?: string | null
  /** Faktura przeciwstawna / nota kompensacyjna */
  offset_doc?: string | null
  category_id?: string | null // kategoria kosztu (invoice_categories)
  category_ai?: boolean // kategorię przypisało AI (znika po ręcznej zmianie)
  scope_id?: string | null // zakres prac (invoice_scopes)
  store_id?: string | null // sklep (invoice_stores)
  project_id?: string | null // projekt (faktura zakupowa: koszt projektu; brak = koszt ogólny)
  cost_split?: boolean // „KILKA”: projekt i kategoria przypisane do każdej pozycji osobno (invoice_line_allocations)
  
  // Metadata from KSeF
  issue_date?: string // Data wystawienia (YYYY-MM-DD)
  invoicing_date?: string // Data wystawienia (ISO timestamp)
  acquisition_date?: string // Data nabycia/pobytu (ISO timestamp)
  permanent_storage_date?: string // Data umieszczenia w magazynie (ISO timestamp)
  
  // Seller/Buyer
  seller_nip: string
  seller_name: string
  buyer_identifier_type?: string // NIP, PESEL, etc
  buyer_identifier_value?: string // ID value (NIP/PESEL)
  buyer_name: string
  
  // Amounts
  net_amount: number
  vat_amount: number
  gross_amount: number
  currency: string // PLN, EUR, etc
  
  // Invoice details
  invoicing_mode?: string // Tryb fakturowania
  invoice_type?: string // Typ faktury
  form_code?: string // Kod formularza
  is_self_invoicing?: boolean
  has_attachment?: boolean
  invoice_hash?: string // Hash faktury dla weryfikacji
  
  // Subject type (sales=Subject1, purchases=Subject2)
  subject_type: KsefInvoiceSubjectType
  
  // Local tracking
  status: KsefImportedInvoiceStatus
  notes?: string // User notes
  tags?: string[] // Tags for categorization
  
  // Audit
  imported_at: string
  created_at: string
  updated_at: string
}

// API Request/Response types
export interface KsefInvoiceMetadataRequest {
  dateFrom: string // YYYY-MM-DD
  dateTo: string // YYYY-MM-DD
  subjectType: 'Subject1' | 'Subject2' | 'Both'
  companyId?: string // Optional, defaults to first company
  page?: number
  pageSize?: number
}

export interface KsefInvoiceMetadataResponse {
  invoices: Array<{
    ksefNumber: string
    invoiceNumber: string
    issueDate: string
    invoicingDate: string
    sellerNip: string
    sellerName: string
    buyerNip?: string
    buyerName?: string
    netAmount: number
    vatAmount: number
    grossAmount: number
    currency: string
    invoiceType?: string
    isAlreadyImported?: boolean
    subject_type: KsefInvoiceSubjectType
  }>
  totalCount: number
  pageCount: number
  currentPage: number
  pageSize: number
}

export interface KsefInvoiceImportRequest {
  selectedInvoices: Array<{
    ksefNumber: string
    subjectType: KsefInvoiceSubjectType
    // dane z podglądu listy KSeF (ekran Integracje → KSeF przesyła je razem z numerem)
    invoiceNumber?: string
    sellerNip?: string
    sellerName?: string
    buyerNip?: string
    buyerName?: string
    netAmount?: number
    vatAmount?: number
    grossAmount?: number
    currency?: string
    issueDate?: string
    invoicingDate?: string
  }>
  companyId?: string // Optional, defaults to first company
}

export interface KsefInvoiceImportResponse {
  success: boolean
  created: number // Count of newly imported
  skipped: number // Count of duplicates/already imported
  failed: number // Count of failures
  errors?: Array<{
    ksefNumber: string
    message: string
  }>
}

export interface KsefImportedInvoiceUpdate {
  notes?: string
  tags?: string[]
  status?: KsefImportedInvoiceStatus
}


// ==================== HR MODULE ====================

// Employee
export interface Employee {
  id: string
  company_id: string
  first_name: string
  last_name: string
  email: string
  phone?: string
  pesel?: string // Polish national ID
  position?: string
  department?: string
  hire_date: string // Date
  birth_date?: string // Date
  street_address?: string
  city?: string
  postal_code?: string
  status: 'active' | 'on_leave' | 'terminated' | 'suspended'
  contract_type: 'employment_contract' | 'civil_law' | 'task_order' | 'b2b' | 'other'
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
  zus_pension_right?: string | null
  zus_disability?: string | null
  fp_relief?: string | null
  fp_relief_until?: string | null
  id_doc_type?: string | null
  id_doc_number?: string | null
  /** płace: PIT-2 złożony (kwota zmniejszająca), PPK, koszty 300 zł, ulga dla młodych, student (zlecenie) */
  pit2?: boolean
  ppk?: boolean
  elevated_costs?: boolean
  youth_relief?: boolean
  student?: boolean
  /** wykształcenie (staż do wymiaru urlopu) */
  education?: string | null
}

// Employment Contract
export interface EmploymentContract {
  id: string
  company_id: string
  employee_id: string
  contract_number: string
  contract_type: 'employment_contract' | 'civil_law' | 'task_order' | 'b2b' | 'other'
  start_date: string // Date
  end_date?: string // Date
  is_permanent: boolean
  salary_gross: number
  salary_currency: string
  salary_type: 'monthly' | 'hourly' | 'project-based'
  hours_per_week: number
  work_location?: string
  document_url?: string
  is_active: boolean
  termination_date?: string // Date
  termination_reason?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// Absence
export interface Absence {
  id: string
  company_id: string
  employee_id: string
  start_date: string // Date
  end_date: string // Date
  days_count: number
  absence_type: 'vacation' | 'sick_leave' | 'unpaid' | 'unexcused' | 'parental' | 'sabbatical' | 'other'
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  reason?: string
  notes?: string
  approved_by?: string
  approved_at?: string // Timestamp
  created_by?: string
  created_at: string
  updated_at: string
}

// Timesheet
export interface Timesheet {
  id: string
  company_id: string
  employee_id: string
  work_date: string // Date
  hours_worked: number
  break_minutes: number
  work_type: 'normal' | 'overtime' | 'night' | 'weekend' | 'holiday'
  status: 'draft' | 'submitted' | 'approved' | 'rejected'
  notes?: string
  approved_by?: string
  approved_at?: string // Timestamp
  created_by?: string
  created_at: string
  updated_at: string
}

// Payroll Record
export interface PayrollRecord {
  id: string
  company_id: string
  employee_id: string
  pay_period_start: string // Date
  pay_period_end: string // Date
  gross_salary: number
  bonuses: number
  overtime_pay: number
  other_earnings: number
  total_earnings: number
  social_security: number
  health_insurance: number
  income_tax: number
  other_deductions: number
  total_deductions: number
  net_salary: number
  status: 'draft' | 'calculated' | 'approved' | 'paid'
  paid_date?: string // Date
  created_by?: string
  created_at: string
  updated_at: string
}

// HR Document
export interface HRDocument {
  id: string
  company_id: string
  employee_id?: string
  document_type: string // cv, contract, evaluation, certificate, medical, other
  document_name: string
  document_url: string
  upload_date: string // Timestamp
  expiry_date?: string // Date
  status: 'active' | 'archived' | 'expired'
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// Medical Exam
export interface MedicalExam {
  id: string
  company_id: string
  employee_id: string
  exam_type: 'occupational_health' | 'general_checkup' | 'specific_exam' | 'other'
  exam_date: string // Date
  next_exam_date?: string // Date
  result: 'pending' | 'normal' | 'abnormal' | 'conditional_approval' | 'requires_action'
  doctor_name?: string
  clinic_name?: string
  document_url?: string
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// BHP Training
export interface BHPTraining {
  id: string
  company_id: string
  employee_id: string
  training_type: 'general_safety' | 'workplace_specific' | 'fire_safety' | 'first_aid' | 'other'
  training_date: string // Date
  next_training_date?: string // Date
  passed: boolean
  score?: number
  trainer_name?: string
  training_organization?: string
  certificate_url?: string
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// HR Alert
export interface HRAlert {
  id: string
  company_id: string
  alert_type: 'contract_ending' | 'license_expiring' | 'medical_exam_due' | 'training_due' | 'other'
  title: string
  description?: string
  employee_id?: string
  contract_id?: string
  alert_date: string // Date
  due_date?: string // Date
  status: 'active' | 'completed' | 'dismissed'
  priority: 'low' | 'normal' | 'high' | 'critical'
  created_by?: string
  created_at: string
  updated_at: string
}

// HR Note
export interface HRNote {
  id: string
  company_id: string
  employee_id: string
  note_type: 'general' | 'performance' | 'incident' | 'warning' | 'commendation'
  title: string
  content: string
  related_to?: string
  is_confidential: boolean
  created_by?: string
  created_at: string
  updated_at: string
}

// HR Dashboard metrics
export interface HRDashboardMetrics {
  total_employees: number
  active_employees: number
  on_leave_employees: number
  terminated_employees: number
  average_salary: number
  total_payroll: number
  contracts_expiring_soon: number
  pending_absences: number
  medical_exams_due: number
  bhp_training_due: number
  upcoming_alerts: HRAlert[]
}

// ==================== PAYROLL MODULE ====================

// Payroll List (Główny dokument payroll)
export interface PayrollList {
  id: string
  company_id: string
  name: string
  pay_period_start: string // Date
  pay_period_end: string // Date
  payment_date: string // Date
  status: 'draft' | 'calculated' | 'ai_reviewed' | 'sent_to_client' | 'client_approved' | 'approved_by_accountant' | 'paid' | 'booked' | 'archived'
  total_gross: number
  total_net: number
  total_company_contributions: number
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// Payroll Entry (Poszczególny wpis dla pracownika)
export interface PayrollEntry {
  id: string
  company_id: string
  payroll_list_id: string
  employee_id: string
  contract_id?: string
  contract_type: 'employment_contract' | 'civil_law' | 'task_order' | 'b2b'
  civil_law_type?: 'full_zus' | 'healthcare_only' | 'no_contributions' | 'student' | 'pensioner' | 'self_employed' | 'foreign'
  
  // Gross salary
  gross_salary: number
  bonuses: number
  other_earnings: number
  
  // ZUS calculations
  zus_employee: number
  zus_employer: number
  zus_ppk: number
  
  // PIT
  pit_tax: number
  pit_tax_advanced: number
  
  // PFRON
  pfron_contribution: number
  
  // Deductions
  health_insurance: number
  social_security: number
  other_deductions: number
  
  // Net salary
  net_salary: number
  
  // Costs (for task_order)
  costs_amount?: number
  
  status: 'draft' | 'calculated' | 'approved' | 'paid' | 'rejected'
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// Salary calculation request
export interface SalaryCalculationRequest {
  gross_salary: number
  contract_type: 'employment_contract' | 'civil_law' | 'task_order' | 'b2b'
  civil_law_type?: 'full_zus' | 'healthcare_only' | 'no_contributions' | 'student' | 'pensioner' | 'self_employed' | 'foreign'
  pay_month: number
  pay_year: number
  bonuses?: number
  other_earnings?: number
  other_deductions?: number
}

// Salary calculation result
export interface SalaryCalculationResult {
  gross_salary: number
  zus_employee: number
  zus_employer: number
  zus_ppk: number
  pit_tax: number
  health_insurance: number
  total_deductions: number
  net_salary: number
  costs_amount?: number
  breakdown: {
    description: string
    amount: number
  }[]
}

// ZUS Declaration
export interface ZusDeclaration {
  id: string
  company_id: string
  payroll_list_id?: string
  declaration_type: 'rca' | 'rza' | 'rsa' | 'dra'
  status: string
  period_year: number
  period_month: number
  total_employees: number
  total_contributions: number
  document_url?: string
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// PIT Declaration
export interface PitDeclaration {
  id: string
  company_id: string
  payroll_list_id?: string
  declaration_type: 'pit_4r' | 'pit_11' | 'pit_8ar'
  status: string
  tax_year: number
  employee_id?: string
  gross_income: number
  tax_withheld: number
  document_url?: string
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// PPK Declaration
export interface PpkDeclaration {
  id: string
  company_id: string
  payroll_list_id?: string
  status: string
  period_year: number
  period_month: number
  total_contributions: number
  document_url?: string
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// PFRON Declaration
export interface PfronDeclaration {
  id: string
  company_id: string
  payroll_list_id?: string
  status: string
  period_year: number
  period_month: number
  total_contribution: number
  document_url?: string
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// Payroll Settings
export interface PayrollSettings {
  id: string
  company_id: string
  year: number
  
  // ZUS rates (percentages)
  zus_pension_employee: number
  zus_pension_employer: number
  zus_disability_employee: number
  zus_disability_employer: number
  zus_sickness_employee: number
  zus_unemployment_employee: number
  zus_unemployment_employer: number
  zus_accident_employer: number
  
  // PPK rates
  ppk_employee_rate: number
  ppk_employer_rate: number
  
  // PIT thresholds
  pit_annual_threshold: number
  pit_basic_rate: number
  pit_high_rate: number
  
  // PFRON threshold
  pfron_threshold: number
  
  notes?: string
  created_by?: string
  created_at: string
  updated_at: string
}

// AI Validation
export interface PayrollAiValidation {
  id: string
  company_id: string
  payroll_entry_id?: string
  payroll_list_id?: string
  
  validation_type: 'salary_increase' | 'unexpected_deduction' | 'missing_contributions' | 'incomplete_data' | 'contract_mismatch' | 'calculation_error' | 'duplicate_entry' | 'threshold_exceeded'
  severity: 'info' | 'warning' | 'error'
  message: string
  suggested_action?: string
  is_resolved: boolean
  resolved_at?: string
  resolved_by?: string
  
  created_at: string
  updated_at: string
}

// Audit Log
export interface PayrollAuditLog {
  id: string
  company_id: string
  payroll_entry_id?: string
  payroll_list_id?: string
  
  action: 'created' | 'modified' | 'deleted' | 'status_changed' | 'approved' | 'paid'
  entity_type: string
  changes?: Record<string, any>
  
  changed_by?: string
  changed_at: string
  ip_address?: string
  user_agent?: string
}

// Payroll Approval
export interface PayrollApproval {
  id: string
  company_id: string
  payroll_list_id: string
  
  role: 'payroll_creator' | 'payroll_reviewer' | 'accountant' | 'company_owner'
  user_id?: string
  
  status: 'pending' | 'approved' | 'rejected'
  feedback?: string
  approved_at?: string
  
  created_at: string
  updated_at: string
}

// Payroll Dashboard
export interface PayrollDashboard {
  current_month_payroll: PayrollList | null
  employees_in_payroll: number
  total_net_salary: number
  total_company_contributions: number
  pending_approvals: number
  recent_validations: PayrollAiValidation[]
  upcoming_declarations: (ZusDeclaration | PitDeclaration | PpkDeclaration | PfronDeclaration)[]
}

