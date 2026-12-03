import type {
  User,
  Company,
  CompanyUser,
  Invoice,
  Contractor,
  Document,
  MonthlyAccountingPeriod,
  Approval,
  WhatsAppMessage,
  Notification,
  ActivityLog,
  MissingDocument,
  Product,
  Warehouse,
  StockMovement,
} from './types'

// ==================== USERS ====================
export const mockUsers: User[] = [
  // Błażej Dąbrowski - Super Admin systemu
  {
    id: 'super-admin-1',
    email: 'bd4@oop.pl',
    name: 'Błażej Dąbrowski',
    role: 'super_admin',
    phone: '+48731282923',
    avatar_url: '',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
  },
  // Anna Werpachowska - główna księgowa (domyślny użytkownik)
  {
    id: 'accountant-anna-1',
    email: 'anna.werpachowska@gmail.com',
    name: 'Anna Werpachowska',
    role: 'accountant',
    phone: '+48 600 100 200',
    avatar_url: '',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
  },
  {
    id: 'user-1',
    email: 'anna.kowalska@biurorachunkowe.pl',
    name: 'Anna Kowalska',
    role: 'accountant',
    phone: '+48600100200',
    avatar_url: '',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
  },
  {
    id: 'user-2',
    email: 'jan.nowak@fachowcy.pl',
    name: 'Jan Nowak',
    role: 'client',
    phone: '+48601200300',
    avatar_url: '',
    created_at: '2024-02-01T00:00:00Z',
    updated_at: '2024-02-01T00:00:00Z',
  },
  {
    id: 'user-3',
    email: 'pawel.wisniewski@fachowcy.pl',
    name: 'Paweł Wiśniewski',
    role: 'client',
    phone: '+48602300400',
    avatar_url: '',
    created_at: '2024-03-01T00:00:00Z',
    updated_at: '2024-03-01T00:00:00Z',
  },
  {
    id: 'user-4',
    email: 'maria.zielinska@goldfish.pl',
    name: 'Maria Zielińska',
    role: 'client',
    phone: '+48603400500',
    avatar_url: '',
    created_at: '2024-04-01T00:00:00Z',
    updated_at: '2024-04-01T00:00:00Z',
  },
  {
    id: 'user-5',
    email: 'tomasz.kaczmarek@task.pl',
    name: 'Tomasz Kaczmarek',
    role: 'client',
    phone: '+48604500600',
    avatar_url: '',
    created_at: '2024-05-01T00:00:00Z',
    updated_at: '2024-05-01T00:00:00Z',
  },
  {
    id: 'user-6',
    email: 'ewa.dabrowska@rama.pl',
    name: 'Ewa Dąbrowska',
    role: 'client',
    phone: '+48605600700',
    avatar_url: '',
    created_at: '2024-06-01T00:00:00Z',
    updated_at: '2024-06-01T00:00:00Z',
  },
  {
    id: 'user-7',
    email: 'blazej.dabrowski@firma.pl',
    name: 'Błażej Dąbrowski',
    role: 'client',
    phone: '+48731282923',
    avatar_url: '',
    created_at: '2024-07-01T00:00:00Z',
    updated_at: '2024-07-01T00:00:00Z',
  },
]

// ==================== COMPANIES ====================
export const mockCompanies = (<unknown>[
  {
    id: 'company-1',
    name: 'Fachowcy',
    nip: '1234567890',
    address: 'ul. Budowlana 15',
    city: 'Warszawa',
    postal_code: '00-001',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
  },
  {
    id: 'company-2',
    name: 'The Goldfish',
    nip: '9876543210',
    address: 'ul. Morska 42',
    city: 'Gdańsk',
    postal_code: '80-001',
    created_at: '2024-02-01T00:00:00Z',
    updated_at: '2024-02-01T00:00:00Z',
  },
  {
    id: 'company-3',
    name: 'TASK',
    nip: '5678901234',
    address: 'ul. Projektowa 8',
    city: 'Kraków',
    postal_code: '30-001',
    created_at: '2024-03-01T00:00:00Z',
    updated_at: '2024-03-01T00:00:00Z',
  },
  {
    id: 'company-4',
    name: 'RAMA',
    nip: '4321098765',
    address: 'ul. Artystyczna 22',
    city: 'Poznań',
    postal_code: '60-001',
    created_at: '2024-04-01T00:00:00Z',
    updated_at: '2024-04-01T00:00:00Z',
  },
  {
    id: 'company-5',
    name: 'Arapacho',
    nip: '1122334455',
    address: 'ul. Indiańska 10',
    city: 'Wrocław',
    postal_code: '50-001',
    created_at: '2024-08-01T00:00:00Z',
    updated_at: '2024-08-01T00:00:00Z',
  },
  {
    id: 'company-6',
    name: 'Szoszoni IT',
    nip: '5566778899',
    address: 'ul. Technologiczna 25',
    city: 'Wrocław',
    postal_code: '50-002',
    created_at: '2024-08-01T00:00:00Z',
    updated_at: '2024-08-01T00:00:00Z',
  },
]) as Company[] // dane demo w starszym kształcie niż typy

// ==================== COMPANY USERS ====================
export const mockCompanyUsers = (<unknown>[
  // Anna Kowalska - księgowa dla wszystkich firm
  { id: 'cu-1', user_id: 'user-1', company_id: 'company-1', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-2', user_id: 'user-1', company_id: 'company-2', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-3', user_id: 'user-1', company_id: 'company-3', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-4', user_id: 'user-1', company_id: 'company-4', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  
  // Jan Nowak - właściciel Fachowcy
  { id: 'cu-5', user_id: 'user-2', company_id: 'company-1', role: 'company_owner', created_at: '2024-02-01T00:00:00Z' },
  
  // Paweł Wiśniewski - fakturzysta w Fachowcy
  { id: 'cu-6', user_id: 'user-3', company_id: 'company-1', role: 'invoicer', created_at: '2024-03-01T00:00:00Z' },
  
  // Maria Zielińska - właściciel The Goldfish i admin w TASK
  { id: 'cu-7', user_id: 'user-4', company_id: 'company-2', role: 'company_owner', created_at: '2024-04-01T00:00:00Z' },
  { id: 'cu-8', user_id: 'user-4', company_id: 'company-3', role: 'company_admin', created_at: '2024-04-01T00:00:00Z' },
  
  // Tomasz Kaczmarek - właściciel TASK i podgląd w RAMA
  { id: 'cu-9', user_id: 'user-5', company_id: 'company-3', role: 'company_owner', created_at: '2024-05-01T00:00:00Z' },
  { id: 'cu-10', user_id: 'user-5', company_id: 'company-4', role: 'viewer', created_at: '2024-05-01T00:00:00Z' },
  
  // Ewa Dąbrowska - właściciel RAMA
  { id: 'cu-11', user_id: 'user-6', company_id: 'company-4', role: 'company_owner', created_at: '2024-06-01T00:00:00Z' },
  
  // Błażej Dąbrowski - admin w 3 firmach (Fachowcy, The Goldfish, TASK)
  { id: 'cu-12', user_id: 'user-7', company_id: 'company-1', role: 'company_admin', created_at: '2024-07-01T00:00:00Z' },
  { id: 'cu-13', user_id: 'user-7', company_id: 'company-2', role: 'company_admin', created_at: '2024-07-01T00:00:00Z' },
  { id: 'cu-14', user_id: 'user-7', company_id: 'company-3', role: 'company_admin', created_at: '2024-07-01T00:00:00Z' },
  
  // Anna Werpachowska (główna księgowa accountant-anna-1):
  // - jako księgowa: dostęp do firm klientów (company-1 do company-4)
  // - jako właściciel: własne firmy (company-5, company-6)
  { id: 'cu-19', user_id: 'accountant-anna-1', company_id: 'company-1', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-20', user_id: 'accountant-anna-1', company_id: 'company-2', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-21', user_id: 'accountant-anna-1', company_id: 'company-3', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-22', user_id: 'accountant-anna-1', company_id: 'company-4', role: 'accountant', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-25', user_id: 'accountant-anna-1', company_id: 'company-5', role: 'company_owner', created_at: '2024-01-01T00:00:00Z' },
  { id: 'cu-26', user_id: 'accountant-anna-1', company_id: 'company-6', role: 'company_owner', created_at: '2024-01-01T00:00:00Z' },
]) as CompanyUser[] // dane demo w starszym kształcie niż typy

// ==================== CONTRACTORS ====================
export const mockContractors: Contractor[] = [
  {
    id: 'contractor-1',
    company_id: 'company-1',
    name: 'SERW 30 Sp. z o.o.',
    nip: '1111111111',
    address: 'ul. Serwisowa 30',
    city: 'Warszawa',
    postal_code: '00-100',
    email: 'biuro@serw30.pl',
    created_at: '2024-01-15T00:00:00Z',
  },
  {
    id: 'contractor-2',
    company_id: 'company-1',
    name: 'BudMat S.A.',
    nip: '2222222222',
    address: 'ul. Materiałowa 5',
    city: 'Warszawa',
    postal_code: '00-200',
    email: 'zamowienia@budmat.pl',
    created_at: '2024-02-01T00:00:00Z',
  },
  {
    id: 'contractor-3',
    company_id: 'company-2',
    name: 'Restauracja Bella',
    nip: '3333333333',
    address: 'ul. Smaczna 12',
    city: 'Gdańsk',
    postal_code: '80-100',
    email: 'kontakt@bella.pl',
    created_at: '2024-03-01T00:00:00Z',
  },
]

// ==================== INVOICES ====================
export const mockInvoices: Invoice[] = [
  {
    id: 'inv-1',
    company_id: 'company-1',
    invoice_number: 'FV/2026/05/001',
    invoice_type: 'vat',
    status: 'issued',
    contractor_id: 'contractor-1',
    issue_date: '2026-05-05',
    sale_date: '2026-05-05',
    due_date: '2026-05-12',
    net_amount: 4500,
    vat_amount: 1035,
    gross_amount: 5535,
    currency: 'PLN',
    description: 'Usługa remontowa',
    items: [
      {
        id: 'item-1',
        name: 'Usługa remontowa - prace wykończeniowe',
        quantity: 1,
        unit: 'usł.',
        net_price: 4500,
        vat_rate: 23,
        net_amount: 4500,
        vat_amount: 1035,
        gross_amount: 5535,
      },
    ],
    created_by: 'user-3',
    created_at: '2026-05-05T10:00:00Z',
    updated_at: '2026-05-05T10:00:00Z',
  },
  {
    id: 'inv-2',
    company_id: 'company-1',
    invoice_number: 'FV/2026/05/002',
    invoice_type: 'vat',
    status: 'draft',
    contractor_id: 'contractor-2',
    issue_date: '2026-05-10',
    sale_date: '2026-05-10',
    due_date: '2026-05-17',
    net_amount: 8200,
    vat_amount: 1886,
    gross_amount: 10086,
    currency: 'PLN',
    description: 'Montaż instalacji',
    items: [
      {
        id: 'item-2',
        name: 'Montaż instalacji elektrycznej',
        quantity: 1,
        unit: 'usł.',
        net_price: 8200,
        vat_rate: 23,
        net_amount: 8200,
        vat_amount: 1886,
        gross_amount: 10086,
      },
    ],
    created_by: 'user-3',
    created_at: '2026-05-10T14:00:00Z',
    updated_at: '2026-05-10T14:00:00Z',
  },
  {
    id: 'inv-3',
    company_id: 'company-2',
    invoice_number: 'FV/2026/05/001',
    invoice_type: 'vat',
    status: 'paid',
    contractor_id: 'contractor-3',
    issue_date: '2026-05-01',
    sale_date: '2026-05-01',
    due_date: '2026-05-08',
    net_amount: 2500,
    vat_amount: 575,
    gross_amount: 3075,
    currency: 'PLN',
    description: 'Catering na wydarzenie',
    items: [
      {
        id: 'item-3',
        name: 'Usługa cateringowa',
        quantity: 1,
        unit: 'usł.',
        net_price: 2500,
        vat_rate: 23,
        net_amount: 2500,
        vat_amount: 575,
        gross_amount: 3075,
      },
    ],
    created_by: 'user-4',
    created_at: '2026-05-01T09:00:00Z',
    updated_at: '2026-05-08T12:00:00Z',
  },
]

// ==================== DOCUMENTS ====================
export const mockDocuments: Document[] = [
  {
    id: 'doc-1',
    company_id: 'company-1',
    document_type: 'cost_invoice',
    status: 'approved',
    file_url: '/documents/faktura-koszty-1.pdf',
    file_name: 'faktura-koszty-1.pdf',
    month: '2026-05',
    ai_invoice_number: 'FZ/123/2026',
    ai_issue_date: '2026-05-02',
    ai_contractor_nip: '9999999999',
    ai_contractor_name: 'Hurtownia Budowlana ABC',
    ai_net_amount: 1500,
    ai_vat_amount: 345,
    ai_gross_amount: 1845,
    ai_currency: 'PLN',
    ai_category: 'Materiały budowlane',
    ai_confidence: 0.95,
    uploaded_by: 'user-2',
    approved_by: 'user-1',
    approved_at: '2026-05-03T10:00:00Z',
    created_at: '2026-05-02T14:00:00Z',
    updated_at: '2026-05-03T10:00:00Z',
  },
  {
    id: 'doc-2',
    company_id: 'company-1',
    document_type: 'receipt',
    status: 'needs_approval',
    file_url: '/documents/paragon-1.jpg',
    file_name: 'paragon-1.jpg',
    month: '2026-05',
    ai_gross_amount: 89.99,
    ai_currency: 'PLN',
    ai_category: 'Artykuły biurowe',
    ai_confidence: 0.82,
    uploaded_by: 'user-3',
    created_at: '2026-05-08T11:00:00Z',
    updated_at: '2026-05-08T11:00:00Z',
  },
  {
    id: 'doc-3',
    company_id: 'company-1',
    document_type: 'zus_transfer',
    status: 'approved',
    file_url: '/documents/przelew-zus-04.pdf',
    file_name: 'przelew-zus-04.pdf',
    month: '2026-04',
    ai_gross_amount: 1418.48,
    ai_confidence: 0.98,
    uploaded_by: 'user-2',
    approved_by: 'user-1',
    approved_at: '2026-05-02T09:00:00Z',
    created_at: '2026-05-01T16:00:00Z',
    updated_at: '2026-05-02T09:00:00Z',
  },
  {
    id: 'doc-4',
    company_id: 'company-1',
    document_type: 'unreadable',
    status: 'unreadable',
    file_url: '/documents/dokument-nieczytelny.jpg',
    file_name: 'dokument-nieczytelny.jpg',
    month: '2026-05',
    ai_confidence: 0.15,
    uploaded_by: 'user-3',
    created_at: '2026-05-09T15:00:00Z',
    updated_at: '2026-05-09T15:00:00Z',
  },
  {
    id: 'doc-5',
    company_id: 'company-2',
    document_type: 'cost_invoice',
    status: 'ai_recognized',
    file_url: '/documents/faktura-goldfish-1.pdf',
    file_name: 'faktura-goldfish-1.pdf',
    month: '2026-05',
    ai_invoice_number: 'FV/456/2026',
    ai_issue_date: '2026-05-04',
    ai_contractor_name: 'Dostawca Ryb Sp. z o.o.',
    ai_net_amount: 3200,
    ai_vat_amount: 256,
    ai_gross_amount: 3456,
    ai_currency: 'PLN',
    ai_category: 'Towary',
    ai_confidence: 0.91,
    uploaded_by: 'user-4',
    created_at: '2026-05-04T10:00:00Z',
    updated_at: '2026-05-04T10:00:00Z',
  },
]

// ==================== MONTHLY ACCOUNTING PERIODS ====================
export const mockMonthlyPeriods = (<unknown>[
  {
    id: 'period-1',
    company_id: 'company-1',
    month: '2026-05',
    status: 'checking',
    received_documents: 8,
    missing_documents: 2,
    zus_amount: 1418.48,
    zus_due_date: '2026-06-20',
    zus_paid: false,
    zus_approved: true,
    vat_amount: 2100,
    vat_due_date: '2026-06-25',
    vat_paid: false,
    vat_approved: false,
    pit_amount: 890,
    pit_due_date: '2026-06-20',
    pit_paid: false,
    pit_approved: false,
    documents_confirmed: false,
    assigned_accountant_id: 'user-1',
    created_at: '2026-05-01T00:00:00Z',
    updated_at: '2026-05-10T12:00:00Z',
  },
  {
    id: 'period-2',
    company_id: 'company-1',
    month: '2026-04',
    status: 'closed',
    received_documents: 12,
    missing_documents: 0,
    zus_amount: 1418.48,
    zus_due_date: '2026-05-20',
    zus_paid: true,
    zus_approved: true,
    vat_amount: 1850,
    vat_due_date: '2026-05-25',
    vat_paid: true,
    vat_approved: true,
    pit_amount: 720,
    pit_due_date: '2026-05-20',
    pit_paid: true,
    pit_approved: true,
    documents_confirmed: true,
    documents_confirmed_at: '2026-04-28T14:00:00Z',
    documents_confirmed_by: 'user-2',
    assigned_accountant_id: 'user-1',
    created_at: '2026-04-01T00:00:00Z',
    updated_at: '2026-05-01T10:00:00Z',
  },
  {
    id: 'period-3',
    company_id: 'company-2',
    month: '2026-05',
    status: 'incomplete',
    received_documents: 5,
    missing_documents: 3,
    zus_amount: 1418.48,
    zus_due_date: '2026-06-20',
    zus_paid: false,
    zus_approved: true,
    documents_confirmed: false,
    assigned_accountant_id: 'user-1',
    created_at: '2026-05-01T00:00:00Z',
    updated_at: '2026-05-08T15:00:00Z',
  },
  {
    id: 'period-4',
    company_id: 'company-3',
    month: '2026-05',
    status: 'settlement_ready',
    received_documents: 15,
    missing_documents: 0,
    zus_amount: 1418.48,
    zus_due_date: '2026-06-20',
    zus_paid: false,
    zus_approved: true,
    vat_amount: 3200,
    vat_due_date: '2026-06-25',
    vat_paid: false,
    vat_approved: true,
    pit_amount: 1450,
    pit_due_date: '2026-06-20',
    pit_paid: false,
    pit_approved: true,
    documents_confirmed: true,
    documents_confirmed_at: '2026-05-08T10:00:00Z',
    documents_confirmed_by: 'user-5',
    assigned_accountant_id: 'user-1',
    created_at: '2026-05-01T00:00:00Z',
    updated_at: '2026-05-10T09:00:00Z',
  },
  {
    id: 'period-5',
    company_id: 'company-4',
    month: '2026-05',
    status: 'waiting_documents',
    received_documents: 2,
    missing_documents: 5,
    documents_confirmed: false,
    assigned_accountant_id: 'user-1',
    created_at: '2026-05-01T00:00:00Z',
    updated_at: '2026-05-05T11:00:00Z',
  },
]) as MonthlyAccountingPeriod[] // dane demo w starszym kształcie niż typy

// ==================== APPROVALS ====================
export const mockApprovals: Approval[] = [
  {
    id: 'approval-1',
    company_id: 'company-1',
    approval_type: 'document',
    status: 'new',
    priority: 'medium',
    title: 'Paragon wymaga zatwierdzenia',
    description: 'AI rozpoznało paragon na kwotę 89,99 zł - artykuły biurowe',
    related_document_id: 'doc-2',
    user_id: 'user-3',
    suggested_action: 'Zatwierdź kategorię: Artykuły biurowe',
    created_at: '2026-05-08T11:05:00Z',
    updated_at: '2026-05-08T11:05:00Z',
  },
  {
    id: 'approval-2',
    company_id: 'company-1',
    approval_type: 'unreadable_document',
    status: 'new',
    priority: 'high',
    title: 'Nieczytelny dokument',
    description: 'System nie był w stanie odczytać przesłanego dokumentu',
    related_document_id: 'doc-4',
    user_id: 'user-3',
    suggested_action: 'Poproś o ponowne przesłanie dokumentu',
    created_at: '2026-05-09T15:05:00Z',
    updated_at: '2026-05-09T15:05:00Z',
  },
  {
    id: 'approval-3',
    company_id: 'company-1',
    approval_type: 'draft_invoice',
    status: 'new',
    priority: 'medium',
    title: 'Faktura robocza do zatwierdzenia',
    description: 'Faktura dla BudMat S.A. na kwotę 8200 zł netto',
    related_invoice_id: 'inv-2',
    user_id: 'user-3',
    suggested_action: 'Sprawdź dane i zatwierdź fakturę',
    created_at: '2026-05-10T14:05:00Z',
    updated_at: '2026-05-10T14:05:00Z',
  },
  {
    id: 'approval-4',
    company_id: 'company-2',
    approval_type: 'client_question',
    status: 'in_progress',
    priority: 'high',
    title: 'Pytanie klienta przez WhatsApp',
    description: 'Klient pyta o możliwość odliczenia VAT od samochodu',
    user_id: 'user-4',
    suggested_action: 'Odpowiedz na pytanie klienta',
    assigned_to: 'user-1',
    created_at: '2026-05-09T10:00:00Z',
    updated_at: '2026-05-09T10:30:00Z',
  },
  {
    id: 'approval-5',
    company_id: 'company-1',
    approval_type: 'ai_handoff',
    status: 'new',
    priority: 'urgent',
    title: 'Sprawa przekazana przez AI',
    description: 'Klient prosi o wystawienie faktury, ale brakuje danych kontrahenta SERW 30',
    user_id: 'user-3',
    suggested_action: 'Uzupełnij dane kontrahenta i wystaw fakturę',
    created_at: '2026-05-10T16:00:00Z',
    updated_at: '2026-05-10T16:00:00Z',
  },
]

// ==================== WHATSAPP MESSAGES ====================
export const mockWhatsAppMessages = (<unknown>[
  {
    id: 'msg-1',
    company_id: 'company-1',
    user_id: 'user-2',
    phone_number: '+48601200300',
    direction: 'incoming',
    message_type: 'text',
    content: 'Ile mam zapłacić ZUS za maj?',
    ai_intent: 'zus_amount_query',
    ai_response: 'Kwota ZUS do zapłaty za maj 2026 wynosi 1418,48 zł. Termin płatności: 20 czerwca 2026.',
    ai_confidence: 0.95,
    needs_human: false,
    human_handled: false,
    created_at: '2026-05-10T09:00:00Z',
  },
  {
    id: 'msg-2',
    company_id: 'company-1',
    user_id: 'user-2',
    phone_number: '+48601200300',
    direction: 'outgoing',
    message_type: 'text',
    content: 'Kwota ZUS do zapłaty za maj 2026 wynosi 1418,48 zł. Termin płatności: 20 czerwca 2026.',
    needs_human: false,
    human_handled: false,
    created_at: '2026-05-10T09:00:05Z',
  },
  {
    id: 'msg-3',
    company_id: 'company-1',
    user_id: 'user-3',
    phone_number: '+48602300400',
    direction: 'incoming',
    message_type: 'voice',
    content: '',
    media_url: '/audio/voice-message-1.ogg',
    voice_transcription: 'Wystaw fakturę dla SERW 30 na 4500 złotych netto za usługę remontową, termin płatności 7 dni',
    ai_intent: 'invoice_creation',
    ai_confidence: 0.88,
    needs_human: true,
    human_handled: false,
    created_at: '2026-05-10T15:30:00Z',
  },
  {
    id: 'msg-4',
    company_id: 'company-2',
    user_id: 'user-4',
    phone_number: '+48603400500',
    direction: 'incoming',
    message_type: 'text',
    content: 'Czy mogę odliczyć VAT od samochodu osobowego używanego w firmie?',
    ai_intent: 'tax_question',
    ai_confidence: 0.72,
    needs_human: true,
    human_handled: false,
    created_at: '2026-05-09T10:00:00Z',
  },
  {
    id: 'msg-5',
    company_id: 'company-1',
    user_id: 'user-2',
    phone_number: '+48601200300',
    direction: 'incoming',
    message_type: 'image',
    content: 'Przesyłam fakturę kosztową',
    media_url: '/documents/whatsapp-faktura.jpg',
    ai_intent: 'document_upload',
    ai_confidence: 0.92,
    needs_human: false,
    human_handled: false,
    created_at: '2026-05-10T11:00:00Z',
  },
]) as WhatsAppMessage[] // dane demo w starszym kształcie niż typy

// ==================== NOTIFICATIONS ====================
export const mockNotifications: Notification[] = [
  {
    id: 'notif-1',
    user_id: 'user-1',
    company_id: 'company-1',
    notification_type: 'document_uploaded',
    title: 'Nowy dokument',
    message: 'Jan Nowak dodał nowy dokument kosztowy',
    read: false,
    action_url: '/documents/doc-1',
    created_at: '2026-05-10T14:00:00Z',
  },
  {
    id: 'notif-2',
    user_id: 'user-1',
    company_id: 'company-1',
    notification_type: 'client_question',
    title: 'Nowe pytanie',
    message: 'Paweł Wiśniewski wysłał pytanie przez WhatsApp',
    read: false,
    action_url: '/whatsapp',
    created_at: '2026-05-10T15:30:00Z',
  },
  {
    id: 'notif-3',
    user_id: 'user-2',
    company_id: 'company-1',
    notification_type: 'tax_approved',
    title: 'Podatek zatwierdzony',
    message: 'Kwota ZUS za maj została zatwierdzona przez księgową',
    read: true,
    read_at: '2026-05-10T10:00:00Z',
    created_at: '2026-05-10T09:30:00Z',
  },
]

// ==================== ACTIVITY LOG ====================
export const mockActivityLogs: ActivityLog[] = [
  {
    id: 'log-1',
    company_id: 'company-1',
    user_id: 'user-3',
    action: 'invoice_created',
    description: 'Utworzono fakturę FV/2026/05/001 dla SERW 30',
    related_entity_type: 'invoice',
    related_entity_id: 'inv-1',
    created_at: '2026-05-05T10:00:00Z',
  },
  {
    id: 'log-2',
    company_id: 'company-1',
    user_id: 'user-2',
    action: 'document_uploaded',
    description: 'Dodano fakturę kosztową faktura-koszty-1.pdf',
    related_entity_type: 'document',
    related_entity_id: 'doc-1',
    created_at: '2026-05-02T14:00:00Z',
  },
  {
    id: 'log-3',
    company_id: 'company-1',
    user_id: 'user-1',
    action: 'document_approved',
    description: 'Zatwierdzono fakturę kosztową faktura-koszty-1.pdf',
    related_entity_type: 'document',
    related_entity_id: 'doc-1',
    created_at: '2026-05-03T10:00:00Z',
  },
  {
    id: 'log-4',
    company_id: 'company-1',
    user_id: 'user-1',
    action: 'tax_approved',
    description: 'Zatwierdzono kwotę ZUS: 1418,48 zł',
    related_entity_type: 'monthly_period',
    related_entity_id: 'period-1',
    created_at: '2026-05-09T11:00:00Z',
  },
]

// ==================== MISSING DOCUMENTS ====================
export const mockMissingDocuments: MissingDocument[] = [
  {
    id: 'missing-1',
    company_id: 'company-1',
    month: '2026-05',
    missing_type: 'cost_invoice',
    description: 'Brakuje faktury za paliwo z dnia 03.05.2026',
    resolved: false,
    created_at: '2026-05-08T10:00:00Z',
  },
  {
    id: 'missing-2',
    company_id: 'company-1',
    month: '2026-05',
    missing_type: 'description',
    description: 'Brak opisu dla dokumentu: paragon-1.jpg',
    resolved: false,
    created_at: '2026-05-08T11:00:00Z',
  },
  {
    id: 'missing-3',
    company_id: 'company-2',
    month: '2026-05',
    missing_type: 'zus_transfer',
    description: 'Brak potwierdzenia przelewu ZUS za kwiecień',
    resolved: false,
    created_at: '2026-05-05T09:00:00Z',
  },
  {
    id: 'missing-4',
    company_id: 'company-2',
    month: '2026-05',
    missing_type: 'documents_confirmation',
    description: 'Klient nie potwierdził kompletu dokumentów',
    resolved: false,
    created_at: '2026-05-10T08:00:00Z',
  },
]

// ==================== HELPER FUNCTIONS ====================
export function getUserById(id: string): User | undefined {
  return mockUsers.find(u => u.id === id)
}

export function getCompanyById(id: string): Company | undefined {
  return mockCompanies.find(c => c.id === id)
}

export function getUserCompanies(userId: string): Company[] {
  const companyIds = mockCompanyUsers
    .filter(cu => cu.user_id === userId)
    .map(cu => cu.company_id)
  return mockCompanies.filter(c => companyIds.includes(c.id))
}

export function getUserRoleInCompany(userId: string, companyId: string): string | undefined {
  const cu = mockCompanyUsers.find(cu => cu.user_id === userId && cu.company_id === companyId)
  return (cu as (CompanyUser & { role?: string }) | undefined)?.role
}

export function getCompanyUsers(companyId: string): (CompanyUser & { user: User })[] {
  return mockCompanyUsers
    .filter(cu => cu.company_id === companyId)
    .map(cu => ({
      ...cu,
      user: mockUsers.find(u => u.id === cu.user_id)!,
    }))
    .filter(cu => cu.user)
}

export function getCompanyDocuments(companyId: string, month?: string): Document[] {
  return mockDocuments.filter(d => 
    d.company_id === companyId && 
    (month ? d.month === month : true)
  )
}

export function getCompanyInvoices(companyId: string): Invoice[] {
  return mockInvoices.filter(i => i.company_id === companyId)
}

export function getCompanyPeriod(companyId: string, month: string): MonthlyAccountingPeriod | undefined {
  return mockMonthlyPeriods.find(p => p.company_id === companyId && p.month === month)
}

export function getCompanyApprovals(companyId: string): Approval[] {
  return mockApprovals.filter(a => a.company_id === companyId)
}

export function getPendingApprovals(): Approval[] {
  return mockApprovals.filter(a => a.status === 'new' || a.status === 'in_progress')
}

export function getCompanyMissingDocuments(companyId: string, month?: string): MissingDocument[] {
  return mockMissingDocuments.filter(m => 
    m.company_id === companyId && 
    !m.resolved &&
    (month ? m.month === month : true)
  )
}

export function getCompanyWhatsAppMessages(companyId: string): WhatsAppMessage[] {
  return mockWhatsAppMessages.filter(m => m.company_id === companyId)
}

export function getUnhandledWhatsAppMessages(): WhatsAppMessage[] {
  return mockWhatsAppMessages.filter(m => m.needs_human && !m.human_handled)
}

// Current logged-in user (for demo purposes - accountant)
export const currentUser = mockUsers[0] // Anna Kowalska - księgowa

// Month status labels
export const monthStatusLabels: Record<string, string> = {
  waiting_documents: 'Czekamy na dokumenty',
  incomplete: 'Dokumenty niekompletne',
  complete: 'Dokumenty kompletne',
  checking: 'W trakcie sprawdzania',
  needs_clarification: 'Wymaga wyjaśnienia',
  ready_for_approval: 'Gotowe do zatwierdzenia',
  settlement_ready: 'Rozliczenie gotowe',
  client_notified: 'Klient poinformowany',
  closed: 'Miesiąc zamknięty',
}

export const monthStatusColors: Record<string, string> = {
  waiting_documents: 'bg-yellow-100 text-yellow-800',
  incomplete: 'bg-orange-100 text-orange-800',
  complete: 'bg-blue-100 text-blue-800',
  checking: 'bg-indigo-100 text-indigo-800',
  needs_clarification: 'bg-red-100 text-red-800',
  ready_for_approval: 'bg-cyan-100 text-cyan-800',
  settlement_ready: 'bg-emerald-100 text-emerald-800',
  client_notified: 'bg-teal-100 text-teal-800',
  closed: 'bg-gray-100 text-gray-800',
}

export const roleLabels: Record<string, string> = {
  super_admin: 'Super Admin',
  accountant_admin: 'Administrator biura',
  accountant: 'Księgowa',
  company_owner: 'Właściciel',
  company_admin: 'Administrator',
  invoicer: 'Fakturzysta',
  document_uploader: 'Dodający dokumenty',
  viewer: 'Podgląd',
}

export const documentStatusLabels: Record<string, string> = {
  received: 'Odebrany',
  ai_recognized: 'Rozpoznany przez AI',
  needs_description: 'Wymaga opisu',
  unreadable: 'Nieczytelny',
  needs_approval: 'Wymaga zatwierdzenia',
  approved: 'Zatwierdzony',
  rejected: 'Odrzucony',
  booked: 'Zaksięgowany',
}

export const documentTypeLabels: Record<string, string> = {
  sales_invoice: 'Faktura sprzedaży',
  cost_invoice: 'Faktura kosztowa',
  receipt: 'Paragon',
  cash_report: 'Raport z kasy fiskalnej',
  zus_transfer: 'Przelew ZUS',
  tax_transfer: 'Przelew podatku',
  bank_statement: 'Wyciąg bankowy',
  contract: 'Umowa',
  unreadable: 'Nieczytelny',
  non_accounting: 'Nieksięgowy',
  other: 'Inny',
}

export const invoiceStatusLabels: Record<string, string> = {
  draft: 'Robocza',
  issued: 'Wystawiona',
  sent: 'Wysłana',
  paid: 'Opłacona',
  overdue: 'Po terminie',
}

export const approvalTypeLabels: Record<string, string> = {
  document: 'Dokument',
  draft_invoice: 'Faktura robocza',
  client_question: 'Pytanie klienta',
  unreadable_document: 'Nieczytelny dokument',
  tax_matter: 'Sprawa podatkowa',
  ai_handoff: 'Przekazane przez AI',
}

export const priorityLabels: Record<string, string> = {
  low: 'Niski',
  medium: 'Średni',
  high: 'Wysoki',
  urgent: 'Pilne',
}

export const priorityColors: Record<string, string> = {
  low: 'bg-gray-100 text-gray-700',
  medium: 'bg-blue-100 text-blue-700',
  high: 'bg-orange-100 text-orange-700',
  urgent: 'bg-red-100 text-red-700',
}

// ==================== PRODUCTS ====================
export const mockProducts: Product[] = [
  {
    id: 'prod-1',
    company_id: 'company-1',
    name: 'Konsultacja prawna',
    description: 'Konsultacja z doradcą prawnym',
    type: 'service',
    unit: 'h',
    net_price: 200,
    vat_rate: 23,
    currency: 'PLN',
    sku: 'CONS-001',
    is_stock_tracked: false,
    stock_quantity: 0,
    min_stock_quantity: 0,
    purchase_price: 0,
    is_active: true,
    created_at: '2024-01-15T10:00:00Z',
  },
  {
    id: 'prod-2',
    company_id: 'company-1',
    name: 'Prowadzenie ksiąg rachunkowych',
    description: 'Miesięczne prowadzenie ksiąg rachunkowych',
    type: 'service',
    unit: 'miesiąc',
    net_price: 500,
    vat_rate: 23,
    currency: 'PLN',
    sku: 'KSIEGI-001',
    is_stock_tracked: false,
    stock_quantity: 0,
    min_stock_quantity: 0,
    purchase_price: 0,
    is_active: true,
    created_at: '2024-01-15T10:00:00Z',
  },
  {
    id: 'prod-3',
    company_id: 'company-1',
    name: 'Oprogramowanie biurowe',
    description: 'Licencja na oprogramowanie biurowe',
    type: 'service',
    unit: 'lic.',
    net_price: 99.99,
    vat_rate: 23,
    currency: 'PLN',
    sku: 'SOFT-001',
    is_stock_tracked: false,
    stock_quantity: 0,
    min_stock_quantity: 0,
    purchase_price: 50,
    is_active: true,
    created_at: '2024-01-15T10:00:00Z',
  },
]

// ==================== WAREHOUSES ====================
export const mockWarehouses: Warehouse[] = [
  {
    id: 'warehouse-1',
    company_id: 'company-1',
    name: 'Magazyn główny',
    is_default: true,
    created_at: '2024-01-01T00:00:00Z',
  },
  {
    id: 'warehouse-2',
    company_id: 'company-2',
    name: 'Magazyn główny',
    is_default: true,
    created_at: '2024-01-01T00:00:00Z',
  },
  {
    id: 'warehouse-3',
    company_id: 'company-3',
    name: 'Magazyn główny',
    is_default: true,
    created_at: '2024-01-01T00:00:00Z',
  },
]

// ==================== STOCK MOVEMENTS ====================
export const mockStockMovements: StockMovement[] = [
  {
    id: 'sm-1',
    company_id: 'company-1',
    warehouse_id: 'warehouse-1',
    product_id: 'prod-1',
    source_document_type: 'manual',
    movement_type: 'in',
    quantity_change: 100,
    quantity_before: 0,
    quantity_after: 100,
    note: 'Przyjęcie początkowe',
    created_by: 'user-1',
    created_at: '2024-01-15T10:00:00Z',
  },
  {
    id: 'sm-2',
    company_id: 'company-1',
    warehouse_id: 'warehouse-1',
    product_id: 'prod-1',
    source_document_type: 'invoice',
    source_document_id: 'inv-1',
    movement_type: 'out',
    quantity_change: -10,
    quantity_before: 100,
    quantity_after: 90,
    note: 'Sprzedaż - faktura FV/2026/05/001',
    created_by: 'user-3',
    created_at: '2026-05-05T10:05:00Z',
  },
]
