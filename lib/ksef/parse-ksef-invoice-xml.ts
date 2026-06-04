/**
 * KSeF Invoice XML Parser
 * Parses UBL/FA format invoices from KSeF
 */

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
 * Normalize NIP - remove non-numeric characters
 */
function normalizeNip(nip?: string): string {
  if (!nip) return ''
  return nip.replace(/\D/g, '')
}

/**
 * Parse date in various formats to ISO string (YYYY-MM-DD)
 */
function parseDate(dateStr?: string): string | undefined {
  if (!dateStr) return undefined

  const trimmed = dateStr.trim()

  // Already in ISO format
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.split('T')[0]
  }

  // Try to parse as ISO
  const date = new Date(trimmed)
  if (!isNaN(date.getTime())) {
    return date.toISOString().split('T')[0]
  }

  return undefined
}

/**
 * Parse number safely
 */
function parseNumber(value?: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined

  const num = Number(value)
  return isNaN(num) ? undefined : num
}

/**
 * Extract text from XML element (handles string or object structure)
 */
function extractText(element?: unknown): string | undefined {
  if (!element) return undefined

  if (typeof element === 'string') {
    return element.trim() || undefined
  }

  if (typeof element === 'object' && element !== null) {
    const obj = element as Record<string, unknown>
    if (typeof obj['#text'] === 'string') {
      return obj['#text'].trim() || undefined
    }
    if (obj['#text'] === undefined && Object.keys(obj).length === 0) {
      return undefined
    }
  }

  return undefined
}

/**
 * Main parser function for KSeF invoice XML
 */
export function parseKsefInvoiceXml(xml: string, companyNip: string): ParsedKsefInvoice {
  const warnings: string[] = []
  let rawParsed: Record<string, unknown> = {}

  try {
    // Try to use fast-xml-parser if available, otherwise fallback
    let parsed: Record<string, unknown>

    try {
      // Dynamic import to avoid hard dependency
      const XMLParser = require('fast-xml-parser').XMLParser
      const parser = new XMLParser({
        ignoreAttributes: false,
        removeNSPrefix: true,
      })
      parsed = parser.parse(xml) as Record<string, unknown>
      rawParsed = parsed
    } catch (e) {
      // Fallback: try JSON parse if XML was pre-parsed
      try {
        parsed = JSON.parse(xml)
        rawParsed = parsed
      } catch {
        warnings.push('XML parser not available - using basic parsing')
        // Very basic XML parsing - just to get structure
        parsed = { Invoice: {} }
      }
    }

    // Navigate through possible XML structures
    const invoiceData = (parsed.Invoice || parsed.invoice || {}) as Record<string, unknown>

    // Extract invoice number
    const invoiceNumber = extractText(invoiceData.InvoiceNumber || invoiceData.invoiceNumber)
    if (!invoiceNumber) {
      warnings.push('Numer faktury nie znaleziony')
    }

    // Extract dates
    const issueDate = parseDate(
      extractText(invoiceData.IssueDate || invoiceData.issueDate)
    )
    const saleDate = parseDate(
      extractText(invoiceData.SaleDate || invoiceData.saleDate || invoiceData.IssueDate)
    )
    const dueDate = parseDate(
      extractText(invoiceData.DueDate || invoiceData.dueDate || invoiceData.PaymentTerms?.DueDate)
    )

    // Extract seller data
    const sellerData = invoiceData.Seller ||
      invoiceData.seller ||
      invoiceData.AccountingSupplierParty ||
      {} as Record<string, unknown>
    const seller = {
      name: extractText(sellerData.Name || sellerData.name),
      nip: extractText(sellerData.NIP || sellerData.nip || sellerData.RegistrationName),
      address: extractText(sellerData.Address || sellerData.address),
    }

    // Extract buyer data
    const buyerData = invoiceData.Buyer ||
      invoiceData.buyer ||
      invoiceData.AccountingCustomerParty ||
      {} as Record<string, unknown>
    const buyer = {
      name: extractText(buyerData.Name || buyerData.name),
      nip: extractText(buyerData.NIP || buyerData.nip || buyerData.RegistrationName),
      address: extractText(buyerData.Address || buyerData.address),
    }

    // Determine direction based on NIPs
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
    } else if (!sellerNip && !buyerNip) {
      warnings.push('NIP firmy nie znaleziony ani jako sprzedawca, ani jako nabywca')
    }

    // Extract amounts
    const amounts = {
      net: parseNumber(invoiceData.NetAmount || invoiceData.netAmount),
      vat: parseNumber(invoiceData.VATAmount || invoiceData.vatAmount),
      gross: parseNumber(invoiceData.GrossAmount || invoiceData.grossAmount || invoiceData.TotalAmount),
      currency: extractText(invoiceData.Currency || invoiceData.currency) || 'PLN',
    }

    // Extract items
    const itemsData = invoiceData.Items || invoiceData.items || invoiceData.InvoiceLine || []
    let itemsArray = Array.isArray(itemsData) ? itemsData : [itemsData].filter(i => i)

    const items = itemsArray.map((item: unknown, index: number) => {
      const itemObj = item as Record<string, unknown>
      return {
        lineNumber: parseNumber(itemObj.LineNumber || itemObj.lineNumber || index + 1),
        name: extractText(itemObj.Name || itemObj.name || itemObj.Item?.Name) || 'Usługa/Towar',
        description: extractText(itemObj.Description || itemObj.description || itemObj.Item?.Description),
        quantity: parseNumber(itemObj.Quantity || itemObj.quantity),
        unit: extractText(itemObj.Unit || itemObj.unit),
        netPrice: parseNumber(itemObj.NetPrice || itemObj.netPrice || itemObj.UnitPrice),
        vatRate: parseNumber(itemObj.VATRate || itemObj.vatRate || itemObj.TaxPercent),
        netAmount: parseNumber(itemObj.NetAmount || itemObj.netAmount || itemObj.LineExtensionAmount),
        vatAmount: parseNumber(itemObj.VATAmount || itemObj.vatAmount),
        grossAmount: parseNumber(itemObj.GrossAmount || itemObj.grossAmount),
        rawLine: itemObj,
      }
    })

    if (items.length === 0) {
      warnings.push('Brak pozycji faktury')
    }

    return {
      source: 'ksef',
      direction,
      invoiceNumber: invoiceNumber || 'UNKNOWN',
      ksefNumber: extractText(invoiceData.KsefNumber || invoiceData.ksefNumber),
      invoiceType: extractText(invoiceData.Type || invoiceData.type) || 'VAT',
      seller,
      buyer,
      contractor,
      dates: {
        issueDate,
        saleDate: saleDate || issueDate,
        dueDate,
      },
      amounts,
      payment: {
        method: extractText(invoiceData.PaymentMethod || invoiceData.paymentMethod),
        dueDate,
        accountNumber: extractText(invoiceData.BankAccount || invoiceData.bankAccount),
      },
      items,
      rawParsed,
      parserWarnings: warnings,
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error)
    warnings.push(`Błąd parsowania XML: ${errorMsg}`)

    // Return partial result with error
    return {
      source: 'ksef',
      direction: 'unknown',
      invoiceNumber: 'PARSING_ERROR',
      seller: {},
      buyer: {},
      contractor: {},
      dates: {},
      amounts: { currency: 'PLN' },
      payment: {},
      items: [],
      rawParsed,
      parserWarnings: warnings,
    }
  }
}
