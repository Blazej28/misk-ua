/**
 * KSeF Invoice Save Helper
 * Handles saving parsed invoices to database with proper relationships
 */

import { SupabaseClient } from '@supabase/supabase-js'
import type { ParsedKsefInvoice } from './parse-ksef-invoice-xml'
import type { Database } from '@/types/supabase'

export type SaveResult = 'created' | 'duplicate' | 'error'

export interface SaveKsefInvoiceOptions {
  supabase: SupabaseClient<Database>
  companyId: string
  userId: string
  parsed: ParsedKsefInvoice
  xml: string
  xmlUrl?: string
  ksefNumber?: string
  rawKsefPayload?: Record<string, unknown>
  importLogId?: string
}

export interface SaveKsefInvoiceResult {
  result: SaveResult
  invoiceId?: string
  message: string
  errors?: Array<{
    code: string
    message: string
  }>
}

/**
 * Check if invoice is duplicate
 */
async function checkDuplicate(
  supabase: SupabaseClient<Database>,
  companyId: string,
  ksefNumber?: string,
  sellerNip?: string,
  buyerNip?: string,
  invoiceNumber?: string,
  issueDate?: string,
  grossAmount?: number
): Promise<{ isDuplicate: boolean; existingId?: string }> {
  // First check by KSeF number if available
  if (ksefNumber) {
    const { data, error } = await supabase
      .from('invoices')
      .select('id')
      .eq('company_id', companyId)
      .eq('ksef_number', ksefNumber)
      .limit(1)
      .single()

    if (data && !error) {
      return { isDuplicate: true, existingId: data.id }
    }
  }

  // Then check by invoice number + date + amount + seller/buyer
  if (invoiceNumber && issueDate && grossAmount) {
    const query = supabase
      .from('invoices')
      .select('id')
      .eq('company_id', companyId)
      .eq('invoice_number', invoiceNumber)
      .eq('issue_date', issueDate)
      .eq('gross_amount', grossAmount)

    if (sellerNip) {
      query.eq('seller_nip', sellerNip)
    }

    const { data, error } = await query.limit(1).single()

    if (data && !error) {
      return { isDuplicate: true, existingId: data.id }
    }
  }

  return { isDuplicate: false }
}

/**
 * Save parsed KSeF invoice to database
 */
export async function saveParsedKsefInvoice(
  options: SaveKsefInvoiceOptions
): Promise<SaveKsefInvoiceResult> {
  const {
    supabase,
    companyId,
    userId,
    parsed,
    xml,
    xmlUrl,
    ksefNumber,
    rawKsefPayload,
    importLogId,
  } = options

  try {
    // Check for duplicate
    const duplicateCheck = await checkDuplicate(
      supabase,
      companyId,
      ksefNumber || parsed.ksefNumber,
      parsed.seller.nip,
      parsed.buyer.nip,
      parsed.invoiceNumber,
      parsed.dates.issueDate,
      parsed.amounts.gross
    )

    if (duplicateCheck.isDuplicate) {
      return {
        result: 'duplicate',
        message: `Faktura ${parsed.invoiceNumber} już istnieje w systemie`,
        invoiceId: duplicateCheck.existingId,
      }
    }

    // Prepare invoice data
    const invoiceData = {
      company_id: companyId,
      direction: parsed.direction,
      source: 'ksef' as const,

      invoice_number: parsed.invoiceNumber,
      invoice_type: (parsed.invoiceType || 'vat').toLowerCase(),

      ksef_number: ksefNumber || parsed.ksefNumber,
      ksef_status: 'downloaded_from_ksef',

      seller_name: parsed.seller.name,
      seller_nip: parsed.seller.nip,
      seller_address: parsed.seller.address,

      buyer_name: parsed.buyer.name,
      buyer_nip: parsed.buyer.nip,
      buyer_address: parsed.buyer.address,

      contractor_id: '', // Will be set later if contractor exists
      contractor_name: parsed.contractor.name,
      contractor_nip: parsed.contractor.nip,

      issue_date: parsed.dates.issueDate,
      sale_date: parsed.dates.saleDate || parsed.dates.issueDate,
      due_date: parsed.dates.dueDate,

      net_amount: parsed.amounts.net || 0,
      vat_amount: parsed.amounts.vat || 0,
      gross_amount: parsed.amounts.gross || 0,
      currency: parsed.amounts.currency || 'PLN',

      payment_method: parsed.payment.method,
      payment_status: 'unknown' as const,

      accounting_status: parsed.direction === 'unknown' ? 'needs_review' : 'new',

      xml_url: xmlUrl,
      raw_xml: xml,
      raw_ksef_payload: rawKsefPayload,
      parser_version: 'fa3-v1',
      parser_warnings: parsed.parserWarnings,

      created_by: userId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    // Insert invoice
    const { data: invoiceInsert, error: invoiceError } = await supabase
      .from('invoices')
      .insert([invoiceData])
      .select('id')
      .single()

    if (invoiceError || !invoiceInsert) {
      return {
        result: 'error',
        message: `Nie udało się zapisać faktury: ${invoiceError?.message}`,
        errors: [
          {
            code: 'invoiceSaveFailed',
            message: invoiceError?.message || 'Brak szczegółów błędu',
          },
        ],
      }
    }

    const invoiceId = invoiceInsert.id

    // Insert invoice items
    if (parsed.items.length > 0) {
      const itemsData = parsed.items.map((item) => ({
        invoice_id: invoiceId,
        line_number: item.lineNumber || 0,
        name: item.name,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit,
        net_price: item.netPrice,
        vat_rate: item.vatRate,
        net_amount: item.netAmount,
        vat_amount: item.vatAmount,
        gross_amount: item.grossAmount,
        raw_line: item.rawLine,
      }))

      const { error: itemsError } = await supabase.from('invoice_items').insert(itemsData)

      if (itemsError) {
        // Items failed but invoice was created - return warning
        console.warn('Failed to save invoice items:', itemsError)
      }
    }

    // Log successful import
    if (importLogId) {
      await supabase.from('ksef_invoice_processing_logs').insert({
        company_id: companyId,
        import_log_id: importLogId,
        invoice_id: invoiceId,
        ksef_number: ksefNumber || parsed.ksefNumber,
        invoice_number: parsed.invoiceNumber,
        step: 'invoiceProcessingCompleted',
        status: 'success',
        message: `Faktura ${parsed.invoiceNumber} została pomyślnie zaimportowana`,
      })
    }

    return {
      result: 'created',
      invoiceId,
      message: `Faktura ${parsed.invoiceNumber} została pomyślnie zapisana`,
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error)

    return {
      result: 'error',
      message: `Błąd zapisywania faktury: ${errorMsg}`,
      errors: [
        {
          code: 'invoiceSaveFailed',
          message: errorMsg,
        },
      ],
    }
  }
}
