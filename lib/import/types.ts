/** Wspólne typy importu danych z innego programu do faktur. */

export interface ImportInvoiceItem {
  name: string
  unit: string | null
  quantity: number | null
  unit_price: number | null
  net: number | null
  vat_rate: string | null
}

export interface ImportInvoice {
  invoice_type: string
  number: string
  issue_date: string
  sale_date: string | null
  due_date: string | null
  counterparty_name: string | null
  counterparty_nip: string | null
  counterparty_address: string | null
  net_amount: number
  vat_amount: number
  gross_amount: number
  currency: string
  corrected_number: string | null
  items: ImportInvoiceItem[]
}

export interface ImportContractor {
  name: string
  nip: string | null
  tax_id: string | null
  address: string | null
  postal_code: string | null
  city: string | null
  country: string
  email: string | null
  phone: string | null
}

export interface ImportProduct {
  name: string
  kind: 'product' | 'service'
  unit: string | null
  net_price: number | null
  vat_rate: string | null
  currency: string
  pkwiu: string | null
}

export type ImportDataset = 'invoices' | 'contractors' | 'products'

export type SourceFormat = 'jpk_fa' | 'jpk_v7' | 'csv' | 'xlsx'

export interface ParsedImport {
  format: SourceFormat
  /** Co rozpoznano w pliku (np. „JPK_FA(4)”, „CSV: kontrahenci”). */
  label: string
  invoices: ImportInvoice[]
  contractors: ImportContractor[]
  products: ImportProduct[]
  /** Wiersze pominięte z powodu błędów (numer wiersza / faktury + powód). */
  skipped: Array<{ ref: string; reason: string }>
  /** Ostrzeżenia dla użytkownika (np. nierozpoznane kolumny). */
  warnings: string[]
}
