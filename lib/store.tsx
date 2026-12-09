'use client'

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'
import type {
  User,
  Company,
  CompanyUser,
  Invoice,
  InvoiceItem,
  InvoicePayment,
  PaymentStatus,
  Contractor,
  Product,
  Warehouse,
  StockMovement,
  Document,
  MonthlyAccountingPeriod,
  Approval,
  WhatsAppMessage,
  Notification,
  ActivityLog,
  MissingDocument,
  UserRole,
  InvoiceStatus,
  DocumentStatus,
  ApprovalStatus,
  MonthStatus,
} from './types'
import {
  mockUsers,
  mockCompanies,
  mockCompanyUsers,
  mockInvoices,
  mockContractors,
  mockDocuments,
  mockMonthlyPeriods,
  mockApprovals,
  mockWhatsAppMessages,
  mockNotifications,
  mockActivityLogs,
  mockMissingDocuments,
  mockProducts,
  mockWarehouses,
  mockStockMovements,
} from './mock-data'

// Generate unique IDs
const generateId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

interface DataStore {
  // Data
  users: User[]
  companies: Company[]
  companyUsers: CompanyUser[]
  invoices: Invoice[]
  invoicePayments: InvoicePayment[]
  contractors: Contractor[]
  products: Product[]
  warehouses: Warehouse[]
  stockMovements: StockMovement[]
  documents: Document[]
  monthlyPeriods: MonthlyAccountingPeriod[]
  approvals: Approval[]
  whatsappMessages: WhatsAppMessage[]
  notifications: Notification[]
  activityLogs: ActivityLog[]
  missingDocuments: MissingDocument[]

  // User CRUD
  addUser: (user: Omit<User, 'id' | 'created_at' | 'updated_at'>) => User
  updateUser: (id: string, updates: Partial<User>) => void
  deleteUser: (id: string) => void

  // Company CRUD
  addCompany: (company: Omit<Company, 'id' | 'created_at' | 'updated_at'>) => Company
  updateCompany: (id: string, updates: Partial<Company>) => void
  deleteCompany: (id: string) => void

  // CompanyUser CRUD
  addCompanyUser: (companyUser: Omit<CompanyUser, 'id' | 'created_at'>) => CompanyUser
  updateCompanyUser: (id: string, updates: Partial<CompanyUser>) => void
  deleteCompanyUser: (id: string) => void

  // Invoice CRUD
  addInvoice: (invoice: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>) => Invoice
  updateInvoice: (id: string, updates: Partial<Invoice>) => void
  deleteInvoice: (id: string) => void
  
  // Invoice document operations (correction, advance, final)
  createCorrectionInvoice: (sourceInvoiceId: string, correction: Omit<Invoice, 'id' | 'created_at' | 'updated_at' | 'related_document_id'>) => Invoice | null
  createAdvanceInvoice: (advance: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>) => Invoice
  createFinalInvoice: (finalInvoice: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>, advanceInvoiceIds: string[]) => Invoice | null
  
  // Get related invoices
  getCorrectionInvoices: (sourceInvoiceId: string) => Invoice[]
  getAdvanceInvoices: (companyId: string) => Invoice[]
  getLinkedAdvances: (finalInvoiceId: string) => Invoice[]
  
  // Invoice Payments CRUD
  addInvoicePayment: (payment: Omit<InvoicePayment, 'id' | 'created_at' | 'updated_at'>) => InvoicePayment
  updateInvoicePayment: (id: string, updates: Partial<InvoicePayment>) => void
  deleteInvoicePayment: (id: string) => void
  getInvoicePayments: (invoiceId: string) => InvoicePayment[]
  getCompanyInvoicePayments: (companyId: string) => InvoicePayment[]

  // Contractor CRUD
  addContractor: (contractor: Omit<Contractor, 'id' | 'created_at'>) => Contractor
  updateContractor: (id: string, updates: Partial<Contractor>) => void
  deleteContractor: (id: string) => void

  // Product CRUD
  addProduct: (product: Omit<Product, 'id' | 'created_at' | 'updated_at'>) => Product
  updateProduct: (id: string, updates: Partial<Product>) => void
  deleteProduct: (id: string) => void
  getCompanyProducts: (companyId: string) => Product[]
  getProductById: (id: string) => Product | undefined

  // Warehouse CRUD
  addWarehouse: (warehouse: Omit<Warehouse, 'id' | 'created_at' | 'updated_at'>) => Warehouse
  updateWarehouse: (id: string, updates: Partial<Warehouse>) => void
  getCompanyWarehouses: (companyId: string) => Warehouse[]
  getDefaultWarehouse: (companyId: string) => Warehouse | undefined
  ensureDefaultWarehouse: (companyId: string) => Warehouse

  // Stock Movement CRUD
  addStockMovement: (movement: Omit<StockMovement, 'id' | 'created_at'>) => StockMovement
  getProductStockMovements: (productId: string) => StockMovement[]
  getCompanyStockMovements: (companyId: string) => StockMovement[]
  getWarehouseProductStock: (warehouseId: string, productId: string) => number

  // Invoice Export/KSeF
  setInvoicePdfUrl: (invoiceId: string, url: string) => void
  setInvoiceXmlUrl: (invoiceId: string, url: string) => void
  setInvoiceKsefStatus: (invoiceId: string, status: any, upo?: string, reference?: string, error?: string) => void
  prepareInvoiceForKsef: (invoiceId: string) => void
  
  // WhatsApp/AI Invoice Creation
  createInvoiceDraftFromWhatsApp: (invoice: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>) => Invoice
  getInvoicesBySource: (companyId: string, source: string) => Invoice[]

  // Document CRUD
  addDocument: (document: Omit<Document, 'id' | 'created_at' | 'updated_at'>) => Document
  updateDocument: (id: string, updates: Partial<Document>) => void
  deleteDocument: (id: string) => void
  createSalesInvoiceDocument: (invoice: Invoice) => Document
  linkInvoiceToDocument: (invoiceId: string, documentId: string) => void
  getInvoiceDocument: (invoiceId: string) => Document | undefined
  getInvoicesByDocument: (documentId: string) => Invoice[]

  // MonthlyPeriod CRUD
  addMonthlyPeriod: (period: Omit<MonthlyAccountingPeriod, 'id' | 'created_at' | 'updated_at'>) => MonthlyAccountingPeriod
  updateMonthlyPeriod: (id: string, updates: Partial<MonthlyAccountingPeriod>) => void

  // Approval CRUD
  addApproval: (approval: Omit<Approval, 'id' | 'created_at' | 'updated_at'>) => Approval
  updateApproval: (id: string, updates: Partial<Approval>) => void
  deleteApproval: (id: string) => void

  // WhatsApp Message CRUD
  addWhatsAppMessage: (message: Omit<WhatsAppMessage, 'id' | 'created_at'>) => WhatsAppMessage
  updateWhatsAppMessage: (id: string, updates: Partial<WhatsAppMessage>) => void

  // Notification CRUD
  addNotification: (notification: Omit<Notification, 'id' | 'created_at'>) => Notification
  markNotificationRead: (id: string) => void
  deleteNotification: (id: string) => void

  // Activity Log
  addActivityLog: (log: Omit<ActivityLog, 'id' | 'created_at'>) => ActivityLog

  // Missing Document CRUD
  addMissingDocument: (doc: Omit<MissingDocument, 'id' | 'created_at'>) => MissingDocument
  resolveMissingDocument: (id: string) => void

  // Helper functions
  getUserById: (id: string) => User | undefined
  getCompanyById: (id: string) => Company | undefined
  getInvoiceById: (id: string) => Invoice | undefined
  getDocumentById: (id: string) => Document | undefined
  getApprovalById: (id: string) => Approval | undefined
  getUserCompanies: (userId: string) => Company[]
  getUserRoleInCompany: (userId: string, companyId: string) => UserRole | undefined
  getCompanyUsers: (companyId: string) => (CompanyUser & { user: User })[]
  getCompanyDocuments: (companyId: string, month?: string) => Document[]
  getCompanyInvoices: (companyId: string) => Invoice[]
  getCompanyContractors: (companyId: string) => Contractor[]
  getContractorById: (id: string) => Contractor | undefined
  getCompanyPeriod: (companyId: string, month: string) => MonthlyAccountingPeriod | undefined
  getCompanyApprovals: (companyId: string) => Approval[]
  getPendingApprovals: () => Approval[]
  getCompanyMissingDocuments: (companyId: string, month?: string) => MissingDocument[]
  getCompanyWhatsAppMessages: (companyId: string) => WhatsAppMessage[]
  getUnhandledWhatsAppMessages: () => WhatsAppMessage[]
  getCompanyActivityLogs: (companyId: string) => ActivityLog[]
  getUserNotifications: (userId: string) => Notification[]
  
  // Load data from database
  loadUserCompaniesFromDb: (userId: string) => Promise<void>
}

const DataStoreContext = createContext<DataStore | null>(null)

const STORAGE_KEY = 'superksiegowa_data'


// Jedna pozycja na firmę: stary zapis w przeglądarce (sprzed 8.12) mógł mieć tę samą firmę dwa razy,
// gdy osoba ma w niej dwie role (np. Właściciel i Księgowa) – wtedy w „Zmień firmę” była podwójnie.
function uniqueById<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}

export function DataStoreProvider({ children }: { children: ReactNode }) {
  // Initialize state from mock data
  const [users, setUsers] = useState<User[]>(mockUsers)
  const [companies, setCompanies] = useState<Company[]>(mockCompanies)
  const [companyUsers, setCompanyUsers] = useState<CompanyUser[]>(mockCompanyUsers)
  const [invoices, setInvoices] = useState<Invoice[]>(mockInvoices)
  const [invoicePayments, setInvoicePayments] = useState<InvoicePayment[]>([])
  const [contractors, setContractors] = useState<Contractor[]>(mockContractors)
  const [products, setProducts] = useState<Product[]>(mockProducts)
  const [warehouses, setWarehouses] = useState<Warehouse[]>(mockWarehouses)
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(mockStockMovements)
  const [documents, setDocuments] = useState<Document[]>(mockDocuments)
  const [monthlyPeriods, setMonthlyPeriods] = useState<MonthlyAccountingPeriod[]>(mockMonthlyPeriods)
  const [approvals, setApprovals] = useState<Approval[]>(mockApprovals)
  const [whatsappMessages, setWhatsappMessages] = useState<WhatsAppMessage[]>(mockWhatsAppMessages)
  const [notifications, setNotifications] = useState<Notification[]>(mockNotifications)
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(mockActivityLogs)
  const [missingDocuments, setMissingDocuments] = useState<MissingDocument[]>(mockMissingDocuments)

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const data = JSON.parse(saved)
        if (data.users) setUsers(data.users)
        if (data.companies) setCompanies(uniqueById(data.companies as Company[]))
        if (data.companyUsers) setCompanyUsers(data.companyUsers)
        if (data.invoices) setInvoices(data.invoices)
        if (data.contractors) setContractors(data.contractors)
        if (data.products) setProducts(data.products)
        if (data.warehouses) setWarehouses(data.warehouses)
        if (data.stockMovements) setStockMovements(data.stockMovements)
        if (data.documents) setDocuments(data.documents)
        if (data.monthlyPeriods) setMonthlyPeriods(data.monthlyPeriods)
        if (data.approvals) setApprovals(data.approvals)
        if (data.whatsappMessages) setWhatsappMessages(data.whatsappMessages)
        if (data.notifications) setNotifications(data.notifications)
        if (data.activityLogs) setActivityLogs(data.activityLogs)
        if (data.missingDocuments) setMissingDocuments(data.missingDocuments)
      }
    } catch (e) {
      console.error('[v0] Failed to load data from localStorage:', e)
    }
  }, [])

  // Save to localStorage on change (debounced 2s)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const data = {
          users,
          companies,
          companyUsers,
          invoices,
          contractors,
          products,
          warehouses,
          stockMovements,
          documents,
          monthlyPeriods,
          approvals,
          whatsappMessages,
          notifications,
          activityLogs,
          missingDocuments,
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
      } catch (e) {
        console.error('[store] localStorage error:', e)
      }
    }, 2000)
    return () => clearTimeout(t)
  }, [users, companies, companyUsers, invoices, contractors, products, warehouses, stockMovements, documents, monthlyPeriods, approvals, whatsappMessages, notifications, activityLogs, missingDocuments])

  const now = () => new Date().toISOString()

  // User CRUD
  const addUser = useCallback((user: Omit<User, 'id' | 'created_at' | 'updated_at'>): User => {
    const newUser: User = {
      ...user,
      id: generateId('user'),
      created_at: now(),
      updated_at: now(),
    }
    setUsers(prev => [...prev, newUser])
    return newUser
  }, [])

  const updateUser = useCallback((id: string, updates: Partial<User>) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...updates, updated_at: now() } : u))
  }, [])

  const deleteUser = useCallback((id: string) => {
    setUsers(prev => prev.filter(u => u.id !== id))
    setCompanyUsers(prev => prev.filter(cu => cu.user_id !== id))
  }, [])

  // Company CRUD
  const addCompany = useCallback((company: Omit<Company, 'id' | 'created_at' | 'updated_at'>): Company => {
    const newCompany: Company = {
      ...company,
      id: generateId('company'),
      created_at: now(),
      updated_at: now(),
    }
    setCompanies(prev => [...prev, newCompany])
    return newCompany
  }, [])

  const updateCompany = useCallback((id: string, updates: Partial<Company>) => {
    setCompanies(prev => prev.map(c => c.id === id ? { ...c, ...updates, updated_at: now() } : c))
  }, [])

  const deleteCompany = useCallback((id: string) => {
    setCompanies(prev => prev.filter(c => c.id !== id))
    setCompanyUsers(prev => prev.filter(cu => cu.company_id !== id))
    setInvoices(prev => prev.filter(i => i.company_id !== id))
    setDocuments(prev => prev.filter(d => d.company_id !== id))
  }, [])

  // CompanyUser CRUD
  const addCompanyUser = useCallback((companyUser: Omit<CompanyUser, 'id' | 'created_at'>): CompanyUser => {
    const newCompanyUser: CompanyUser = {
      ...companyUser,
      id: generateId('cu'),
      created_at: now(),
    }
    setCompanyUsers(prev => [...prev, newCompanyUser])
    return newCompanyUser
  }, [])

  const updateCompanyUser = useCallback((id: string, updates: Partial<CompanyUser>) => {
    setCompanyUsers(prev => prev.map(cu => cu.id === id ? { ...cu, ...updates } : cu))
  }, [])

  const deleteCompanyUser = useCallback((id: string) => {
    setCompanyUsers(prev => prev.filter(cu => cu.id !== id))
  }, [])

  // Invoice CRUD
  const addInvoice = useCallback((invoice: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>): Invoice => {
    const newInvoice: Invoice = {
      ...invoice,
      id: generateId('inv'),
      created_at: now(),
      updated_at: now(),
    }
    setInvoices(prev => [...prev, newInvoice])
    return newInvoice
  }, [])

  const updateInvoice = useCallback((id: string, updates: Partial<Invoice>) => {
    setInvoices(prev => prev.map(i => i.id === id ? { ...i, ...updates, updated_at: now() } : i))
  }, [])

  const deleteInvoice = useCallback((id: string) => {
    setInvoices(prev => prev.filter(i => i.id !== id))
  }, [])
  
  // Invoice document operations
  const createCorrectionInvoice = useCallback((sourceInvoiceId: string, correction: Omit<Invoice, 'id' | 'created_at' | 'updated_at' | 'related_document_id'>): Invoice | null => {
    const sourceInvoice = invoices.find(i => i.id === sourceInvoiceId)
    if (!sourceInvoice) return null
    
    // Validate source invoice
    if (!['issued', 'sent', 'paid'].includes(sourceInvoice.status)) return null
    if (!['vat', 'non_vat'].includes(sourceInvoice.invoice_type)) return null
    
    const correctionInvoice: Invoice = {
      ...correction,
      id: generateId('inv'),
      invoice_type: 'correction',
      related_document_id: sourceInvoiceId,
      created_at: now(),
      updated_at: now(),
    }
    setInvoices(prev => [...prev, correctionInvoice])
    return correctionInvoice
  }, [invoices])
  
  const createAdvanceInvoice = useCallback((advance: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>): Invoice => {
    const advanceInvoice: Invoice = {
      ...advance,
      id: generateId('inv'),
      invoice_type: 'advance',
      created_at: now(),
      updated_at: now(),
    }
    setInvoices(prev => [...prev, advanceInvoice])
    return advanceInvoice
  }, [])
  
  const createFinalInvoice = useCallback((finalInvoice: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>, advanceInvoiceIds: string[]): Invoice | null => {
    // Validate all advance invoices exist and are valid
    const advances = invoices.filter(i => advanceInvoiceIds.includes(i.id))
    if (advances.length !== advanceInvoiceIds.length) return null
    if (!advances.every(a => a.invoice_type === 'advance')) return null
    
    // All advances must be from same contractor
    const contractors = new Set(advances.map(a => a.contractor_id))
    if (contractors.size > 1) return null
    if ([...contractors][0] !== finalInvoice.contractor_id) return null
    
    // Total advance amount cannot exceed final amount
    const totalAdvance = advances.reduce((sum, a) => sum + a.gross_amount, 0)
    if (totalAdvance > finalInvoice.gross_amount) return null
    
    const finalInv: Invoice = {
      ...finalInvoice,
      id: generateId('inv'),
      invoice_type: 'final',
      advance_invoice_ids_linked: advanceInvoiceIds,
      total_advance_amount: totalAdvance,
      created_at: now(),
      updated_at: now(),
    }
    setInvoices(prev => [...prev, finalInv])
    return finalInv
  }, [invoices])
  
  const getCorrectionInvoices = useCallback((sourceInvoiceId: string): Invoice[] => {
    return invoices.filter(i => 
      i.invoice_type === 'correction' && 
      i.related_document_id === sourceInvoiceId
    )
  }, [invoices])
  
  const getAdvanceInvoices = useCallback((companyId: string): Invoice[] => {
    return invoices.filter(i => 
      i.company_id === companyId && 
      i.invoice_type === 'advance'
    )
  }, [invoices])
  
  const getLinkedAdvances = useCallback((finalInvoiceId: string): Invoice[] => {
    const finalInvoice = invoices.find(i => i.id === finalInvoiceId)
    if (!finalInvoice?.advance_invoice_ids_linked) return []
    
    return invoices.filter(i => 
      finalInvoice.advance_invoice_ids_linked!.includes(i.id)
    )
  }, [invoices])
  
  // Invoice Payments CRUD
  const addInvoicePayment = useCallback((payment: Omit<InvoicePayment, 'id' | 'created_at' | 'updated_at'>): InvoicePayment => {
    const newPayment: InvoicePayment = {
      ...payment,
      id: generateId('payment'),
      created_at: now(),
    }
    setInvoicePayments(prev => [...prev, newPayment])
    
    // Update invoice payment status and amounts
    updateInvoicePaymentStatus(payment.invoice_id)
    
    return newPayment
  }, [invoices])
  
  const updateInvoicePayment = useCallback((id: string, updates: Partial<InvoicePayment>) => {
    setInvoicePayments(prev => prev.map(p => 
      p.id === id ? { ...p, ...updates, updated_at: now() } : p
    ))
    
    // Find the invoice and update its status
    const payment = invoicePayments.find(p => p.id === id)
    if (payment) {
      updateInvoicePaymentStatus(payment.invoice_id)
    }
  }, [invoicePayments, invoices])
  
  const deleteInvoicePayment = useCallback((id: string) => {
    const payment = invoicePayments.find(p => p.id === id)
    setInvoicePayments(prev => prev.filter(p => p.id !== id))
    
    // Update invoice payment status after removal
    if (payment) {
      updateInvoicePaymentStatus(payment.invoice_id)
    }
  }, [invoicePayments, invoices])
  
  const getInvoicePayments = useCallback((invoiceId: string): InvoicePayment[] => {
    return invoicePayments.filter(p => p.invoice_id === invoiceId)
  }, [invoicePayments])
  
  const getCompanyInvoicePayments = useCallback((companyId: string): InvoicePayment[] => {
    return invoicePayments.filter(p => p.company_id === companyId)
  }, [invoicePayments])
  
  // Helper function to update invoice payment status and amounts
  const updateInvoicePaymentStatus = useCallback((invoiceId: string) => {
    const invoice = invoices.find(i => i.id === invoiceId)
    if (!invoice) return
    
    const payments = invoicePayments.filter(p => p.invoice_id === invoiceId)
    const paid_amount = payments.reduce((sum, p) => sum + p.amount, 0)
    const remaining_amount = invoice.gross_amount - paid_amount
    
    // Determine payment status
    let payment_status: PaymentStatus = 'unpaid'
    
    if (invoice.status === 'cancelled') {
      payment_status = 'cancelled'
    } else if (paid_amount >= invoice.gross_amount) {
      payment_status = 'paid'
    } else if (paid_amount > 0) {
      payment_status = 'partially_paid'
    } else if (new Date(invoice.due_date) < new Date()) {
      payment_status = 'overdue'
    }
    
    updateInvoice(invoiceId, {
      paid_amount,
      remaining_amount,
      payment_status,
      paid_at: payment_status === 'paid' ? now() : undefined,
    })
  }, [invoices, invoicePayments])

  // Contractor CRUD
  const addContractor = useCallback((contractor: Omit<Contractor, 'id' | 'created_at'>): Contractor => {
    const newContractor: Contractor = {
      ...contractor,
      id: generateId('contractor'),
      created_at: now(),
    }
    setContractors(prev => [...prev, newContractor])
    return newContractor
  }, [])

  const updateContractor = useCallback((id: string, updates: Partial<Contractor>) => {
    setContractors(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c))
  }, [])

  const deleteContractor = useCallback((id: string) => {
    setContractors(prev => prev.filter(c => c.id !== id))
  }, [])
  
  const getCompanyContractors = useCallback((companyId: string): Contractor[] => {
    return contractors.filter(c => c.company_id === companyId)
  }, [contractors])
  
  const getContractorById = useCallback((id: string): Contractor | undefined => {
    return contractors.find(c => c.id === id)
  }, [contractors])

  // Product CRUD
  const addProduct = useCallback((product: Omit<Product, 'id' | 'created_at' | 'updated_at'>): Product => {
    const newProduct: Product = {
      ...product,
      id: generateId('prod'),
      created_at: now(),
      updated_at: now(),
    }
    setProducts(prev => [...prev, newProduct])
    return newProduct
  }, [])

  const updateProduct = useCallback((id: string, updates: Partial<Product>) => {
    setProducts(prev => prev.map(p => p.id === id ? { ...p, ...updates, updated_at: now() } : p))
  }, [])

  const deleteProduct = useCallback((id: string) => {
    // Check if product is used in any invoice items
    const isUsed = invoices.some(i => i.items.some(item => item.product_id === id))
    if (isUsed) {
      // Instead of deleting, deactivate the product
      updateProduct(id, { is_active: false })
      return
    }
    setProducts(prev => prev.filter(p => p.id !== id))
  }, [invoices])

  const getCompanyProducts = useCallback((companyId: string): Product[] => {
    return products.filter(p => p.company_id === companyId)
  }, [products])

  const getProductById = useCallback((id: string): Product | undefined => {
    return products.find(p => p.id === id)
  }, [products])

  // Warehouse CRUD
  const addWarehouse = useCallback((warehouse: Omit<Warehouse, 'id' | 'created_at' | 'updated_at'>): Warehouse => {
    const newWarehouse: Warehouse = {
      ...warehouse,
      id: generateId('warehouse'),
      created_at: now(),
      updated_at: now(),
    }
    setWarehouses(prev => [...prev, newWarehouse])
    return newWarehouse
  }, [])

  const updateWarehouse = useCallback((id: string, updates: Partial<Warehouse>) => {
    setWarehouses(prev => prev.map(w => w.id === id ? { ...w, ...updates, updated_at: now() } : w))
  }, [])

  const getCompanyWarehouses = useCallback((companyId: string): Warehouse[] => {
    return warehouses.filter(w => w.company_id === companyId)
  }, [warehouses])

  const getDefaultWarehouse = useCallback((companyId: string): Warehouse | undefined => {
    return warehouses.find(w => w.company_id === companyId && w.is_default)
  }, [warehouses])

  const ensureDefaultWarehouse = useCallback((companyId: string): Warehouse => {
    const existing = getDefaultWarehouse(companyId)
    if (existing) return existing
    
    return addWarehouse({
      company_id: companyId,
      name: 'Magazyn główny',
      is_default: true,
    })
  }, [warehouses])

  // Stock Movement CRUD
  const addStockMovement = useCallback((movement: Omit<StockMovement, 'id' | 'created_at'>): StockMovement => {
    const newMovement: StockMovement = {
      ...movement,
      id: generateId('sm'),
      created_at: now(),
    }
    setStockMovements(prev => [...prev, newMovement])
    return newMovement
  }, [])

  const getProductStockMovements = useCallback((productId: string): StockMovement[] => {
    return stockMovements.filter(m => m.product_id === productId)
  }, [stockMovements])

  const getCompanyStockMovements = useCallback((companyId: string): StockMovement[] => {
    return stockMovements.filter(m => m.company_id === companyId)
  }, [stockMovements])

  const getWarehouseProductStock = useCallback((warehouseId: string, productId: string): number => {
    const movements = stockMovements.filter(m => m.warehouse_id === warehouseId && m.product_id === productId)
    const totalMovement = movements.reduce((sum, m) => sum + m.quantity_change, 0)
    return Math.max(0, totalMovement)
  }, [stockMovements])

  // Invoice Export/KSeF
  const setInvoicePdfUrl = useCallback((invoiceId: string, url: string) => {
    updateInvoice(invoiceId, { pdf_url: url })
  }, [invoices])

  const setInvoiceXmlUrl = useCallback((invoiceId: string, url: string) => {
    updateInvoice(invoiceId, { xml_url: url })
  }, [invoices])

  const setInvoiceKsefStatus = useCallback((invoiceId: string, status: any, upo?: string, reference?: string, error?: string) => {
    const updates: any = { ksef_status: status }
    if (upo) updates.ksef_upo = upo
    if (reference) updates.ksef_reference_number = reference
    if (error) updates.ksef_error = error
    updateInvoice(invoiceId, updates)
  }, [invoices])

  const prepareInvoiceForKsef = useCallback((invoiceId: string) => {
    const invoice = invoices.find(i => i.id === invoiceId)
    if (!invoice || invoice.status !== 'issued') {
      console.error('[v0] Cannot prepare invoice for KSeF: not issued')
      return
    }
    
    // Ustaw status na ready_to_send
    setInvoiceKsefStatus(invoiceId, 'ready_to_send')
  }, [invoices])

  // WhatsApp/AI Invoice Creation
  const createInvoiceDraftFromWhatsApp = useCallback((invoice: Omit<Invoice, 'id' | 'created_at' | 'updated_at'>): Invoice => {
    const newInvoice: Invoice = {
      ...invoice,
      id: generateId('inv'),
      created_at: now(),
      updated_at: now(),
    }
    setInvoices(prev => [...prev, newInvoice])
    
    // Add activity log
    addActivityLog({
      company_id: invoice.company_id,
      user_id: invoice.created_by,
      action: 'create_invoice_draft_from_whatsapp',
      related_entity_type: 'invoice',
      related_entity_id: newInvoice.id,
      description: `Draft invoice created from WhatsApp: ${invoice.description}`,
    })
    
    return newInvoice
  }, [])

  const getInvoicesBySource = useCallback((companyId: string, source: string): Invoice[] => {
    return invoices.filter(i => i.company_id === companyId && i.source === source)
  }, [invoices])

  // Document CRUD
  const addDocument = useCallback((document: Omit<Document, 'id' | 'created_at' | 'updated_at'>): Document => {
    const newDocument: Document = {
      ...document,
      id: generateId('doc'),
      created_at: now(),
      updated_at: now(),
    }
    setDocuments(prev => [...prev, newDocument])
    return newDocument
  }, [])

  const updateDocument = useCallback((id: string, updates: Partial<Document>) => {
    setDocuments(prev => prev.map(d => d.id === id ? { ...d, ...updates, updated_at: now() } : d))
  }, [])

  const deleteDocument = useCallback((id: string) => {
    setDocuments(prev => prev.filter(d => d.id !== id))
  }, [])

  const createSalesInvoiceDocument = useCallback((invoice: Invoice): Document => {
    const doc = addDocument({
      company_id: invoice.company_id,
      document_type: 'sales_invoice',
      status: 'received',
      file_url: invoice.pdf_url || '',
      file_name: `${invoice.invoice_number}.pdf`,
      month: invoice.issue_date.substring(0, 7),
      related_invoice_id: invoice.id,
      ai_invoice_number: invoice.invoice_number,
      ai_issue_date: invoice.issue_date,
      ai_sale_date: invoice.sale_date,
      ai_net_amount: invoice.net_amount,
      ai_vat_amount: invoice.vat_amount,
      ai_gross_amount: invoice.gross_amount,
      ai_currency: invoice.currency,
      uploaded_by: invoice.created_by,
    })
    
    // Update invoice with document reference
    updateInvoice(invoice.id, { related_document_id: doc.id })
    
    return doc
  }, [addDocument, updateInvoice])

  const linkInvoiceToDocument = useCallback((invoiceId: string, documentId: string) => {
    updateInvoice(invoiceId, { related_document_id: documentId })
    
    const invoice = invoices.find(i => i.id === invoiceId)
    if (invoice) {
      updateDocument(documentId, { related_invoice_id: invoiceId })
    }
  }, [updateInvoice, updateDocument, invoices])

  const getInvoiceDocument = useCallback((invoiceId: string): Document | undefined => {
    const invoice = invoices.find(i => i.id === invoiceId)
    if (!invoice?.related_document_id) return undefined
    return documents.find(d => d.id === invoice.related_document_id)
  }, [invoices, documents])

  const getInvoicesByDocument = useCallback((documentId: string): Invoice[] => {
    return invoices.filter(i => i.related_document_id === documentId)
  }, [invoices])

  // MonthlyPeriod CRUD
  const addMonthlyPeriod = useCallback((period: Omit<MonthlyAccountingPeriod, 'id' | 'created_at' | 'updated_at'>): MonthlyAccountingPeriod => {
    const newPeriod: MonthlyAccountingPeriod = {
      ...period,
      id: generateId('period'),
      created_at: now(),
      updated_at: now(),
    }
    setMonthlyPeriods(prev => [...prev, newPeriod])
    return newPeriod
  }, [])

  const updateMonthlyPeriod = useCallback((id: string, updates: Partial<MonthlyAccountingPeriod>) => {
    setMonthlyPeriods(prev => prev.map(p => p.id === id ? { ...p, ...updates, updated_at: now() } : p))
  }, [])

  // Approval CRUD
  const addApproval = useCallback((approval: Omit<Approval, 'id' | 'created_at' | 'updated_at'>): Approval => {
    const newApproval: Approval = {
      ...approval,
      id: generateId('approval'),
      created_at: now(),
      updated_at: now(),
    }
    setApprovals(prev => [...prev, newApproval])
    return newApproval
  }, [])

  const updateApproval = useCallback((id: string, updates: Partial<Approval>) => {
    setApprovals(prev => prev.map(a => a.id === id ? { ...a, ...updates, updated_at: now() } : a))
  }, [])

  const deleteApproval = useCallback((id: string) => {
    setApprovals(prev => prev.filter(a => a.id !== id))
  }, [])

  // WhatsApp Message CRUD
  const addWhatsAppMessage = useCallback((message: Omit<WhatsAppMessage, 'id' | 'created_at'>): WhatsAppMessage => {
    const newMessage: WhatsAppMessage = {
      ...message,
      id: generateId('msg'),
      created_at: now(),
    }
    setWhatsappMessages(prev => [...prev, newMessage])
    return newMessage
  }, [])

  const updateWhatsAppMessage = useCallback((id: string, updates: Partial<WhatsAppMessage>) => {
    setWhatsappMessages(prev => prev.map(m => m.id === id ? { ...m, ...updates } : m))
  }, [])

  // Notification CRUD
  const addNotification = useCallback((notification: Omit<Notification, 'id' | 'created_at'>): Notification => {
    const newNotification: Notification = {
      ...notification,
      id: generateId('notif'),
      created_at: now(),
    }
    setNotifications(prev => [newNotification, ...prev])
    return newNotification
  }, [])

  const markNotificationRead = useCallback((id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true, read_at: now() } : n))
  }, [])

  const deleteNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id))
  }, [])

  // Activity Log
  const addActivityLog = useCallback((log: Omit<ActivityLog, 'id' | 'created_at'>): ActivityLog => {
    const newLog: ActivityLog = {
      ...log,
      id: generateId('log'),
      created_at: now(),
    }
    setActivityLogs(prev => [newLog, ...prev])
    return newLog
  }, [])

  // Missing Document CRUD
  const addMissingDocument = useCallback((doc: Omit<MissingDocument, 'id' | 'created_at'>): MissingDocument => {
    const newDoc: MissingDocument = {
      ...doc,
      id: generateId('missing'),
      created_at: now(),
    }
    setMissingDocuments(prev => [...prev, newDoc])
    return newDoc
  }, [])

  const resolveMissingDocument = useCallback((id: string) => {
    setMissingDocuments(prev => prev.map(m => m.id === id ? { ...m, resolved: true, resolved_at: now() } : m))
  }, [])

  // Helper functions
  const getUserById = useCallback((id: string) => users.find(u => u.id === id), [users])
  const getCompanyById = useCallback((id: string) => companies.find(c => c.id === id), [companies])
  const getInvoiceById = useCallback((id: string) => invoices.find(i => i.id === id), [invoices])
  const getDocumentById = useCallback((id: string) => documents.find(d => d.id === id), [documents])
  const getApprovalById = useCallback((id: string) => approvals.find(a => a.id === id), [approvals])

  const getUserCompanies = useCallback((userId: string): Company[] => {
    const companyIds = new Set(companyUsers
      .filter(cu => cu.user_id === userId)
      .map(cu => cu.company_id))
    return uniqueById(companies.filter(c => companyIds.has(c.id)))
  }, [companyUsers, companies])

  const getUserRoleInCompany = useCallback((userId: string, companyId: string): UserRole | undefined => {
    const cu = companyUsers.find(cu => cu.user_id === userId && cu.company_id === companyId)
    // rola z bazy (company_users.role) jest w obiekcie wczytanym z DB, poza typem CompanyUser
    return (cu as (CompanyUser & { role?: UserRole }) | undefined)?.role
  }, [companyUsers])

  const getCompanyUsers = useCallback((companyId: string): (CompanyUser & { user: User })[] => {
    return companyUsers
      .filter(cu => cu.company_id === companyId)
      .map(cu => ({
        ...cu,
        user: users.find(u => u.id === cu.user_id)!,
      }))
      .filter(cu => cu.user)
  }, [companyUsers, users])

  const getCompanyDocuments = useCallback((companyId: string, month?: string): Document[] => {
    return documents.filter(d =>
      d.company_id === companyId &&
      (month ? d.month === month : true)
    )
  }, [documents])

  const getCompanyInvoices = useCallback((companyId: string): Invoice[] => {
    return invoices.filter(i => i.company_id === companyId)
  }, [invoices])

  const getCompanyPeriod = useCallback((companyId: string, month: string): MonthlyAccountingPeriod | undefined => {
    return monthlyPeriods.find(p => p.company_id === companyId && p.month === month)
  }, [monthlyPeriods])

  const getCompanyApprovals = useCallback((companyId: string): Approval[] => {
    return approvals.filter(a => a.company_id === companyId)
  }, [approvals])

  const getPendingApprovals = useCallback((): Approval[] => {
    return approvals.filter(a => a.status === 'new' || a.status === 'in_progress')
  }, [approvals])

  const getCompanyMissingDocuments = useCallback((companyId: string, month?: string): MissingDocument[] => {
    return missingDocuments.filter(m =>
      m.company_id === companyId &&
      !m.resolved &&
      (month ? m.month === month : true)
    )
  }, [missingDocuments])

  const getCompanyWhatsAppMessages = useCallback((companyId: string): WhatsAppMessage[] => {
    return whatsappMessages.filter(m => m.company_id === companyId)
  }, [whatsappMessages])

  const getUnhandledWhatsAppMessages = useCallback((): WhatsAppMessage[] => {
    return whatsappMessages.filter(m => m.needs_human && !m.human_handled)
  }, [whatsappMessages])

  const getCompanyActivityLogs = useCallback((companyId: string): ActivityLog[] => {
    return activityLogs.filter(l => l.company_id === companyId)
  }, [activityLogs])

  const getUserNotifications = useCallback((userId: string): Notification[] => {
    return notifications.filter(n => n.user_id === userId)
  }, [notifications])

  // Load user's companies from database
  const loadUserCompaniesFromDb = useCallback(async (userId: string): Promise<void> => {
    try {
      const response = await fetch(`/api/company?userId=${userId}`)
      if (!response.ok) {
        console.error('[v0] Failed to load companies from DB:', response.status)
        return
      }
      
      const data = await response.json()
      if (data.success && data.companies) {
        // Merge database companies with existing companies (avoid duplicates by ID)
        const dbCompanies = data.companies.map((c: Record<string, unknown>) => ({
          id: c.id,
          name: c.name,
          nip: c.nip,
          regon: c.regon || '',
          krs: c.krs || '',
          address: c.address || '',
          street: c.street || '',
          city: c.city || '',
          postal_code: c.postal_code || '',
          voivodeship: c.voivodeship || '',
          legal_form: c.legal_form ?? null,
          tax_form: c.tax_form || 'not_set',
          ryczalt_rate: c.ryczalt_rate ?? null,
          accounting_records: c.accounting_records ?? null,
          pkd_main: c.pkd_main ?? null,
          ip_box: c.ip_box === true,
          vat_payer: c.vat_payer ?? true,
          status: c.status || 'active',
          superadmin_access: c.superadmin_access === true,
          is_demo: c.is_demo === true,
          demo_kind: (c.demo_kind as string | null) ?? null,
          created_at: c.created_at || new Date().toISOString(),
          updated_at: c.updated_at || new Date().toISOString(),
        }))
        
        // Also create company_user entries
        const dbCompanyUsers = data.companies.map((c: Record<string, unknown>) => ({
          id: `cu-db-${c.id}-${userId}`,
          company_id: c.id as string,
          user_id: userId,
          role: (c.role || 'company_owner') as UserRole,
        }))
        
        // Baza jest źródłem prawdy dla firm tego użytkownika: podmienia jego przypisania w całości,
        // żeby firmy usunięte (ukryte) albo stare wpisy z pamięci przeglądarki znikały z przełącznika firm.
        const dbById = new Map<string, Company>(dbCompanies.map((c: Company) => [c.id, c]))
        setCompanies(prev => {
          const existingIds = new Set(prev.map(c => c.id))
          const updated = prev.map(c => dbById.get(c.id) ?? c)
          const added = dbCompanies.filter((c: Company) => !existingIds.has(c.id))
          return uniqueById([...updated, ...added])
        })

        setCompanyUsers(prev => uniqueById([
          ...prev.filter(cu => cu.user_id !== userId),
          ...dbCompanyUsers,
        ]))

        console.log('[v0] Loaded', dbCompanies.length, 'companies from database for user', userId)
      }
    } catch (error) {
      console.error('[v0] Error loading companies from DB:', error)
    }
  }, [])

  const store: DataStore = {
    users,
    companies,
    companyUsers,
    invoices,
    invoicePayments,
    contractors,
    products,
    warehouses,
    stockMovements,
    documents,
    monthlyPeriods,
    approvals,
    whatsappMessages,
    notifications,
    activityLogs,
    missingDocuments,
    addUser,
    updateUser,
    deleteUser,
    addCompany,
    updateCompany,
    deleteCompany,
    addCompanyUser,
    updateCompanyUser,
    deleteCompanyUser,
    addInvoice,
    updateInvoice,
    deleteInvoice,
    createCorrectionInvoice,
    createAdvanceInvoice,
    createFinalInvoice,
    getCorrectionInvoices,
    getAdvanceInvoices,
    getLinkedAdvances,
    addInvoicePayment,
    updateInvoicePayment,
    deleteInvoicePayment,
    getInvoicePayments,
    getCompanyInvoicePayments,
    addContractor,
    updateContractor,
    deleteContractor,
    addProduct,
    updateProduct,
    deleteProduct,
    getCompanyProducts,
    getProductById,
    addWarehouse,
    updateWarehouse,
    getCompanyWarehouses,
    getDefaultWarehouse,
    ensureDefaultWarehouse,
    addStockMovement,
    getProductStockMovements,
    getCompanyStockMovements,
    getWarehouseProductStock,
    setInvoicePdfUrl,
    setInvoiceXmlUrl,
    setInvoiceKsefStatus,
    prepareInvoiceForKsef,
    createInvoiceDraftFromWhatsApp,
    getInvoicesBySource,
    addDocument,
    updateDocument,
    deleteDocument,
    createSalesInvoiceDocument,
    linkInvoiceToDocument,
    getInvoiceDocument,
    getInvoicesByDocument,
    addMonthlyPeriod,
    updateMonthlyPeriod,
    addApproval,
    updateApproval,
    deleteApproval,
    addWhatsAppMessage,
    updateWhatsAppMessage,
    addNotification,
    markNotificationRead,
    deleteNotification,
    addActivityLog,
    addMissingDocument,
    resolveMissingDocument,
    getUserById,
    getCompanyById,
    getInvoiceById,
    getDocumentById,
    getApprovalById,
    getUserCompanies,
    getUserRoleInCompany,
    getCompanyUsers,
    getCompanyDocuments,
    getCompanyInvoices,
    getCompanyContractors,
    getContractorById,
    getCompanyPeriod,
    getCompanyApprovals,
    getPendingApprovals,
    getCompanyMissingDocuments,
    getCompanyWhatsAppMessages,
    getUnhandledWhatsAppMessages,
    getCompanyActivityLogs,
    getUserNotifications,
    loadUserCompaniesFromDb,
  }

  return (
    <DataStoreContext.Provider value={store}>
      {children}
    </DataStoreContext.Provider>
  )
}

export function useDataStore() {
  const context = useContext(DataStoreContext)
  if (!context) {
    throw new Error('useDataStore must be used within DataStoreProvider')
  }
  return context
}
