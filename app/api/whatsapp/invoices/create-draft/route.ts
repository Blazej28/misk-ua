import { NextRequest, NextResponse } from 'next/server'
import type { WhatsAppMessage, Invoice, Contractor } from '@/lib/types'
import {
  detectInvoiceCreationIntent,
  extractInvoiceData,
  createDraftInvoiceFromExtraction,
  validateInvoiceDraft,
  formatInvoiceSummaryForWhatsApp,
} from '@/lib/ai-invoice-creator'
import { sendWhatsAppMessage } from '@/lib/whatsapp'
import { requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * Handle invoice creation intent from WhatsApp
 * POST /api/whatsapp/invoices/create-draft
 */
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.companyId, { permission: 'invoices', module: 'whatsapp' })
  if (__g.error) return __g.error
  try {
    const { messageId, message, phoneNumber, companyId, userId, contractors } = await request.json()

    // 1. Detect invoice creation intent
    const { isInvoiceIntent, confidence } = detectInvoiceCreationIntent(message)
    
    if (!isInvoiceIntent || confidence < 40) {
      return NextResponse.json({
        success: false,
        error: 'Not an invoice creation intent',
        confidence,
      }, { status: 400 })
    }

    // 2. Extract invoice data from message
    const extraction = extractInvoiceData(message)

    // 3. Find or create contractor
    let contractor: Contractor | undefined
    let needsVerification = false

    if (extraction.contractorNip) {
      // Find existing contractor by NIP
      contractor = contractors.find((c: Contractor) => c.nip === extraction.contractorNip)
    }

    if (!contractor && extraction.contractorName) {
      // Try to find by name
      contractor = contractors.find((c: Contractor) => 
        c.name.toLowerCase().includes(extraction.contractorName!.toLowerCase())
      )
    }

    // If no contractor found, need to ask user or create placeholder
    if (!contractor) {
      if (!extraction.contractorName) {
        // Ask for contractor name
        await sendWhatsAppMessage({
          to: phoneNumber,
          message: '❓ Nie rozpoznaję kontrahenta. Podaj nazwę firmy/osoby, dla której wystawić fakturę.',
        })
        
        return NextResponse.json({
          success: false,
          error: 'Missing contractor name',
          needsContractorInfo: true,
        }, { status: 400 })
      }

      // Contractor will be created as needing verification
      needsVerification = true
      contractor = {
        id: `temp-contractor-${Date.now()}`,
        company_id: companyId,
        name: extraction.contractorName,
        nip: extraction.contractorNip,
        email: extraction.contractorEmail,
        phone: extraction.contractorPhone,
        is_customer: true,
        created_at: new Date().toISOString(),
      }
    }

    // 4. Create draft invoice
    const draftInvoice = createDraftInvoiceFromExtraction(extraction, companyId, userId, contractor)
    
    // 5. Validate draft
    const validation = validateInvoiceDraft(draftInvoice)
    
    if (!validation.isValid) {
      // Ask for missing information
      const missingFields = validation.errors.join(', ')
      await sendWhatsAppMessage({
        to: phoneNumber,
        message: `❌ Brakuje informacji do wystawienia faktury:\n${missingFields}\n\nSpróbuj ponownie ze wszystkimi danymi.`,
      })

      return NextResponse.json({
        success: false,
        error: 'Missing required fields',
        missingFields: validation.errors,
      }, { status: 400 })
    }

    // 6. Send summary to WhatsApp
    const summary = formatInvoiceSummaryForWhatsApp(extraction, contractor)
    
    const messageResult = await sendWhatsAppMessage({
      to: phoneNumber,
      message: summary,
    })

    if (!messageResult.success) {
      return NextResponse.json({
        success: false,
        error: 'Failed to send WhatsApp message',
      }, { status: 500 })
    }

    // 7. Return draft invoice data for database storage
    return NextResponse.json({
      success: true,
      invoice: draftInvoice,
      contractor: needsVerification ? { ...contractor, needsVerification: true } : contractor,
      extraction: {
        confidence: extraction.confidence,
        extracted: {
          description: extraction.description,
          netAmount: extraction.netAmount,
          grossAmount: extraction.grossAmount,
          vatRate: extraction.vatRate,
          paymentTerms: extraction.paymentTermsDays,
        },
      },
      messageId,
      relatedWhatsAppMessageId: messageId,
    })
  } catch (error) {
    console.error('[invoices/create-draft] Error:', error)
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 })
  }
}
