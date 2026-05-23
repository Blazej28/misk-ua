// ==================== USER & AUTH ====================
export type UserRole = 
  | 'super_admin'           // Właściciel platformy / Super Admin
  | 'accountant_admin'      // Administrator biura księgowego
  | 'accountant'            // Księgowa
  | 'company_owner'         // Właściciel firmy / klient główny
  | 'company_admin'         // Administrator firmy
  | 'invoicer'              // Fakturzysta
  | 'document_uploader'     // Osoba dodająca dokumenty
  | 'viewer'                // Podgląd

// Role użytkownika w kontekście firmy (uprawnienia w company_users)
export type CompanyUserRole = 
  | 'owner'                 // Właściciel firmy
  | 'admin'                 // Administrator
  | 'whatsapp_contact'      // Kontakt WhatsApp
  | 'notification_recipient'// Odbiorca powiadomień
  | 'invoicer'              // Fakturzysta
  | 'document_uploader'     // Dodający dokumenty
  | 'viewer'                // Tylko podgląd

export const COMPANY_USER_ROLE_LABELS: Record<CompanyUserRole, string> = {
  owner: 'Właściciel',
  admin: 'Administrator',
  whatsapp_contact: 'Kontakt WhatsApp',
  notification_recipient: 'Odbiorca powiadomień',
  invoicer: 'Fakturzysta',
  document_uploader: 'Dodający dokumenty',
  viewer: 'Tylko podgląd',
}

export interface User {
  id: string
  email: string
  name: string
  phone?: string
  avatar_url?: string
  created_at: string
  updated_at: string
}

export interface Company {
  id: string
  name: string
  nip: string
  address?: string
  city?: string
  postal_code?: string
  logo_url?: string
  created_at: string
  updated_at: string
}

export interface CompanyUser {
  id: string
  user_id: string
  company_id: string
  role: UserRole
  // Nowe pola uprawnień
  roles?: CompanyUserRole[]
  receives_whatsapp_notifications?: boolean
  receives_panel_notifications?: boolean
  is_primary_contact?: boolean
  whatsapp_number?: string
  notification_email?: string
  can_send_missing_notifications?: boolean
  can_receive_missing_notifications?: boolean
  created_at: string
  user?: User
  company?: Company
}

export interface Role {
  id: string
  name: UserRole
  display_name: string
  description: string
  permissions: string[]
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
  companies?: Company[] // Firmy powiązane z tym numerem (gdy numer jest wspólny)
}

// ==================== TAX OBLIGATIONS ====================
export type TaxType = 'VAT' | 'PIT' | 'CIT' | 'ZUS' | 'ZUS_SPOLKA' | 'PPK' | 'OTHER'
export type TaxObligationStatus = 'pending' | 'paid' | 'overdue' | 'partially_paid'

export const TAX_TYPE_LABELS: Record<TaxType, string> = {
  VAT: 'VAT',
  PIT: 'PIT',
  CIT: 'CIT',
  ZUS: 'ZUS Pracownicy',
  ZUS_SPOLKA: 'ZUS Wspólnicy',
  PPK: 'PPK',
  OTHER: 'Inne',
}

export const TAX_STATUS_LABELS: Record<TaxObligationStatus, string> = {
  pending: 'Do zapłaty',
  paid: 'Opłacone',
  overdue: 'Po terminie',
  partially_paid: 'Częściowo opłacone',
}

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
  | 'draft'       // robocza
  | 'issued'      // wystawiona
  | 'sent'        // wysłana
  | 'paid'        // opłacona
  | 'overdue'     // po terminie

export type InvoiceType = 
  | 'vat'         // Faktura VAT
  | 'non_vat'     // Faktura bez VAT
  | 'proforma'    // Faktura pro forma
  | 'correction'  // Faktura korekta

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
  net_amount: number
  vat_amount: number
  gross_amount: number
  currency: string
  description?: string
  items: InvoiceItem[]
  pdf_url?: string
  created_by: string
  created_at: string
  updated_at: string
}

export interface InvoiceItem {
  id: string
  name: string
  quantity: number
  unit: string
  net_price: number
  vat_rate: number
  net_amount: number
  vat_amount: number
  gross_amount: number
}

export interface Contractor {
  id: string
  company_id: string
  name: string
  nip?: string
  address?: string
  city?: string
  postal_code?: string
  email?: string
  phone?: string
  created_at: string
}

// ==================== DOCUMENTS ====================
export type DocumentStatus = 
  | 'received'              // odebrany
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
  | 'zus_transfer'          // potwierdzenie przelewu ZUS
  | 'tax_transfer'          // potwierdzenie przelewu podatku
  | 'bank_statement'        // wyciąg bankowy
  | 'contract'              // umowa
  | 'unreadable'            // nieczytelny
  | 'non_accounting'        // nieksięgowy
  | 'other'                 // inny

export interface Document {
  id: string
  company_id: string
  document_type: DocumentType
  status: DocumentStatus
  file_url: string
  file_name: string
  month: string // format: "2026-05"
  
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

export interface MonthlyAccountingPeriod {
  id: string
  company_id: string
  month: string // format: "2026-05"
  status: MonthStatus
  
  // Documents counts
  received_documents: number
  missing_documents: number
  
  // Tax amounts (approved by accountant)
  zus_amount?: number
  zus_due_date?: string
  zus_paid: boolean
  zus_approved: boolean
  
  vat_amount?: number
  vat_due_date?: string
  vat_paid: boolean
  vat_approved: boolean
  
  pit_amount?: number
  pit_due_date?: string
  pit_paid: boolean
  pit_approved: boolean
  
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
export type MessageDirection = 'incoming' | 'outgoing'
export type MessageType = 'text' | 'image' | 'document' | 'voice' | 'button_response'

export interface WhatsAppMessage {
  id: string
  company_id?: string
  user_id?: string
  user?: User
  
  phone_number: string
  direction: MessageDirection
  message_type: MessageType
  
  content: string
  media_url?: string
  voice_transcription?: string
  
  ai_intent?: string
  ai_response?: string
  ai_confidence?: number
  
  needs_human: boolean
  human_handled: boolean
  handled_by?: string
  handled_at?: string
  
  created_at: string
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

// ==================== ACTIVITY LOG ====================
export type ActivityAction = 
  | 'invoice_created'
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
export type ClientNotificationType = 'missing_documents' | 'document_received' | 'reminder' | 'system'
export type ClientNotificationStatus = 'unread' | 'read' | 'resolved'

export interface ClientNotification {
  id: string
  company_id: string
  user_id?: string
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
  created_at: string
  read_at?: string
}

// ==================== AI CENTER ====================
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

export type AIDocumentClass = 'invoice' | 'receipt' | 'contract' | 'bank_statement' | 'payroll' | 'other'
export type AIAnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type AIAnalysisType = 'classification' | 'extraction' | 'ocr'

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
  direction: 'incoming' | 'outgoing'
  status: string
  user_phone?: string
  user_name?: string
  company_id?: string
  company_name?: string
  ai_analysis_status?: AIAnalysisStatus
  ai_document_class?: AIDocumentClass
  created_at: string
  // Joined data
  ai_analysis?: AIDocumentAnalysis
}

export const AI_DOCUMENT_CLASS_LABELS: Record<AIDocumentClass, string> = {
  invoice: 'Faktura VAT',
  receipt: 'Paragon',
  contract: 'Umowa',
  bank_statement: 'Wyciąg bankowy',
  payroll: 'Lista płac',
  other: 'Inny dokument',
}
