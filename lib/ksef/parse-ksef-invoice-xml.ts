/**
 * KSeF Invoice XML Parser - v2
 * 
 * Parses XML invoices from KSeF (Krajowy System e-Faktur) and extracts structured data.
 * Uses fast-xml-parser for robust XML handling.
 */

import { XMLParser } from 'fast-xml-parser'

export interface ParsedKsefInvoice {
  source: 'ksef'
  direction: 'sales' | 'purchase' | 'unknown'

  invoiceNumber: string
  ksefNumber?: string
  invoiceType?: string

  seller: {
    name?: string
    nip?: string
    address?: string
  }

  buyer: {
    name?: string
    nip?: string
    address?: string
  }

  contractor: {
    name?: string
    nip?: string
  }

  dates: {
    issueDate?: string
    saleDate?: string
    dueDate?: string
  }

  amounts: {
    net?: number
    vat?: number
    gross?: number
    currency?: string
  }

  payment: {
    method?: string
    dueDate?: string
    accountNumber?: string
  }

  items: Array<{
    lineNumber?: number
    name: string
    description?: string
    quantity?: number
    unit?: string
    netPrice?: number
    vatRate?: number
    netAmount?: number
    vatAmount?: number
    grossAmount?: number
    rawLine: Record<string, unknown>
  }>

  rawParsed: Record<string, unknown>
  parserWarnings: string[]
}

/**
 * Normalize NIP by removing non-numeric characters
 */
function normalizeNip(nip?: string): string {
  if (!nip) return ''
  return String(nip).replace(/\D/g, '')
}

/**
 * Parse date safely to ISO format
 */
function parseDate(dateStr: any): string | undefined {
  if (!dateStr) return undefined
  
  const str = String(dateStr).trim()
  
  // Already ISO format
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.split('T')[0]
  }
  
  // Try parsing as date
  const date = new Date(str)
  if (!isNaN(date.getTime())) {
    return date.toISOString().split('T')[0]
  }
  
  return undefined
}

/**
 * Convert to number safely
 */
function toNumber(val: any): number | undefined {
  if (val === null || val === undefined || val === '') return undefined
  const num = Number(val)
  return isNaN(num) ? undefined : num
}

/**
 * Extract text content from XML element
 */
function getText(elem: any): string | undefined {
  if (!elem) return undefined
  if (typeof elem === 'string') return elem.trim() || undefined
  if (typeof elem === 'object' && '#text' in elem) {
    return String(elem['#text']).trim() || undefined
  }
  return undefined
}

/**
 * Get nested path from object
 */
function getPath(obj: any, path: string): any {
  return path.split('.').reduce((curr, key) => curr?.[key], obj)
}

/**
 * Parse KSeF Invoice XML with support for multiple FA formats
 */
export async function parseKsefInvoiceXml(
  xml: string,
  companyNip: string
): Promise<ParsedKsefInvoice> {
  const warnings: string[] = []
  let rawParsed: any = {}

  try {
    // Validate XML
    if (!xml || xml.trim().length === 0) {
      throw new Error('XML jest pusty')
    }

    // Parse XML
    const parser = new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
      parseTagValue: false,
    })

    try {
      rawParsed = parser.parse(xml)
    } catch (parseError) {
      throw new Error(
        `Błąd parsowania XML: ${parseError instanceof Error ? parseError.message : 'błąd nieznany'}`
      )
    }

    // Find invoice root (try multiple common paths)
    const invoice =
      rawParsed.Invoice ||
      rawParsed.FA ||
      rawParsed.invoice ||
      rawParsed.fa ||
      getPath(rawParsed, 'root.Invoice') ||
      getPath(rawParsed, 'root.FA')

    if (!invoice) {
      throw new Error('Nie znaleziono faktury w XML')
    }

    // Extract invoice number (try multiple field names)
    const invoiceNumber =
      getText(invoice.InvoiceNumber) ||
      getText(invoice.Number) ||
      getText(invoice.Numer) ||
      getText(invoice.number) ||
      getText(invoice.numer) ||
      getText(getPath(invoice, 'Header.Number')) ||
      getText(getPath(invoice, 'Header.Numer')) ||
      undefined

    if (!invoiceNumber) {
      warnings.push('Brak numeru faktury')
    }

    // Extract type
    const invoiceType =
      getText(invoice.InvoiceType) ||
      getText(invoice.Type) ||
      getText(invoice.type) ||
      getText(invoice.Typ) ||
      'vat'

    // Extract KSeF number
    const ksefNumber =
      getText(invoice.KsefNumber) ||
      getText(invoice.ReferenceNumber) ||
      getText(getPath(invoice, 'Header.KsefNumber'))

    // Extract seller
    const sellerData = invoice.Seller || invoice.seller || invoice.Issuer || invoice.issuer || {}
    const seller = {
      name:
        getText(sellerData.Name) ||
        getText(sellerData.FullName) ||
        getText(sellerData.name) ||
        getText(getPath(sellerData, 'CompanyName')),
      nip: normalizeNip(
        getText(sellerData.NIP) ||
          getText(sellerData.Nip) ||
          getText(sellerData.nip) ||
          getText(getPath(sellerData, 'RegistrationNumber'))
      ),
      address:
        getText(sellerData.Address) ||
        getText(sellerData.address) ||
        getText(getPath(sellerData, 'StreetName')),
    }

    // Extract buyer
    const buyerData = invoice.Buyer || invoice.buyer || invoice.Customer || invoice.customer || {}
    const buyer = {
      name:
        getText(buyerData.Name) ||
        getText(buyerData.FullName) ||
        getText(buyerData.name) ||
        getText(getPath(buyerData, 'CompanyName')),
      nip: normalizeNip(
        getText(buyerData.NIP) ||
          getText(buyerData.Nip) ||
          getText(buyerData.nip) ||
          getText(getPath(buyerData, 'RegistrationNumber'))
      ),
      address:
        getText(buyerData.Address) ||
        getText(buyerData.address) ||
        getText(getPath(buyerData, 'StreetName')),
    }

    // Determine direction
    const cleanCompanyNip = normalizeNip(companyNip)
    const sellerNip = normalizeNip(seller.nip)
    const buyerNip = normalizeNip(buyer.nip)

    let direction: 'sales' | 'purchase' | 'unknown' = 'unknown'
    let contractor = buyer

    if (sellerNip && sellerNip === cleanCompanyNip) {
      direction = 'sales'
      contractor = buyer
    } else if (buyerNip && buyerNip === cleanCompanyNip) {
      direction = 'purchase'
      contractor = seller
    } else {
      warnings.push('NIP firmy nie pasuje ani do sprzedawcy, ani do nabywcy')
    }

    // Extract dates
    const issueDate = parseDate(
      getText(invoice.IssueDate) ||
        getText(invoice.IssueDateTime) ||
        getText(invoice.issueDate) ||
        getText(getPath(invoice, 'Header.IssueDate'))
    )

    const saleDate = parseDate(
      getText(invoice.SaleDate) ||
        getText(invoice.saleDate) ||
        getText(getPath(invoice, 'Header.SaleDate')) ||
        issueDate
    )

    const dueDate = parseDate(
      getText(invoice.DueDate) ||
        getText(invoice.PaymentDueDate) ||
        getText(invoice.dueDate) ||
        getText(getPath(invoice, 'PaymentTerms.DueDate'))
    )

    // Extract amounts
    const netAmount = toNumber(
      getText(invoice.NetAmount) ||
        getText(invoice.NetTotal) ||
        getText(invoice.netAmount) ||
        getText(getPath(invoice, 'MonetaryTotal.LineExtensionAmount'))
    )

    const vatAmount = toNumber(
      getText(invoice.VATAmount) ||
        getText(invoice.VatAmount) ||
        getText(invoice.vatAmount) ||
        getText(getPath(invoice, 'MonetaryTotal.TaxTotal'))
    )

    const grossAmount = toNumber(
      getText(invoice.GrossAmount) ||
        getText(invoice.TotalAmount) ||
        getText(invoice.Total) ||
        getText(invoice.grossAmount) ||
        getText(getPath(invoice, 'MonetaryTotal.TotalAmount'))
    )

    const currency =
      getText(invoice.Currency) ||
      getText(invoice.currency) ||
      getText(getPath(invoice, 'Header.Currency')) ||
      'PLN'

    // Extract items
    let items: ParsedKsefInvoice['items'] = []
    const itemsArray = invoice.Items || invoice.InvoiceLines || invoice.Lines || []
    const itemsList = Array.isArray(itemsArray) ? itemsArray : itemsArray ? [itemsArray] : []

    items = itemsList.map((item: any, index: number) => ({
      lineNumber: toNumber(getText(item.LineNumber) || getText(item.Number)) || index + 1,
      name:
        getText(item.Name) ||
        getText(item.Description) ||
        getText(item.name) ||
        'Pozycja bez nazwy',
      description: getText(item.Description) || getText(item.description),
      quantity: toNumber(getText(item.Quantity) || getText(item.quantity)),
      unit: getText(item.Unit) || getText(item.UnitCode) || getText(item.unit),
      netPrice: toNumber(getText(item.UnitPrice) || getText(item.NetPrice)),
      vatRate: toNumber(getText(item.VATRate) || getText(item.TaxPercent)),
      netAmount: toNumber(
        getText(item.NetAmount) ||
          getText(item.LineAmount) ||
          getText(getPath(item, 'TaxTotal.TaxableAmount'))
      ),
      vatAmount: toNumber(getText(item.VATAmount) || getText(getPath(item, 'TaxTotal.TaxAmount'))),
      grossAmount: toNumber(
        getText(item.GrossAmount) ||
          getText(item.Total) ||
          getText(getPath(item, 'TaxTotal.TotalAmount'))
      ),
      rawLine: item,
    }))

    if (!issueDate) {
      warnings.push('Brak daty wystawienia')
    }

    if (!seller.nip && !buyer.nip) {
      warnings.push('Brak NIP sprzedawcy i nabywcy')
    }

    if (!netAmount && !grossAmount && items.length === 0) {
      warnings.push('Brak kwot i pozycji faktury')
    }

    return {
      source: 'ksef',
      direction,
      invoiceNumber: invoiceNumber || 'UNKNOWN',
      ksefNumber,
      invoiceType: String(invoiceType),
      seller,
      buyer,
      contractor,
      dates: {
        issueDate,
        saleDate: saleDate || issueDate,
        dueDate,
      },
      amounts: {
        net: netAmount,
        vat: vatAmount,
        gross: grossAmount,
        currency,
      },
      payment: {
        method: getText(invoice.PaymentMethod) || getText(invoice.paymentMethod),
        dueDate,
        accountNumber: getText(invoice.BankAccount) || getText(invoice.bankAccount),
      },
      items,
      rawParsed,
      parserWarnings: warnings,
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error)
    throw new Error(`Błąd parsowania faktury KSeF: ${errorMsg}`)
  }
}

