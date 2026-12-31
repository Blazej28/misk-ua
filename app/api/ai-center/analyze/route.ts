import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { generateText } from '@/lib/ai/private'
import { Output } from 'ai'
import { z } from 'zod'
import { requireRowCompanyAccess, requireStaff } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'
import { AI_MODELS } from '@/lib/ai/models'
import { aiBudgetExceededLimit, aiBudgetText } from '@/lib/ai/budget'

// Klasyfikacja + odczyt: do 45 s + 60 s modelu
export const maxDuration = 120

// Schema dla klasyfikacji dokumentu
const classificationSchema = z.object({
  document_class: z.enum(['invoice', 'receipt', 'contract', 'bank_statement', 'payroll', 'other']),
  confidence: z.number().min(0).max(1),
  reasoning: z.string(),
})

// Schema dla ekstrakcji danych z faktury
const invoiceExtractionSchema = z.object({
  vendor_name: z.string().nullable(),
  vendor_nip: z.string().nullable(),
  vendor_address: z.string().nullable(),
  invoice_number: z.string().nullable(),
  invoice_date: z.string().nullable(),
  due_date: z.string().nullable(),
  net_amount: z.number().nullable(),
  vat_amount: z.number().nullable(),
  gross_amount: z.number().nullable(),
  currency: z.string().nullable(),
  payment_method: z.string().nullable(),
  items: z
    .array(
      z.object({
        description: z.string(),
        quantity: z.number().nullable(),
        unit: z.string().nullable(),
        unit_price: z.number().nullable(),
        vat_rate: z.string().nullable(),
        net_amount: z.number().nullable(),
        gross_amount: z.number().nullable(),
      }),
    )
    .nullable(),
})

// Schema dla ekstrakcji danych z paragonu
const receiptExtractionSchema = z.object({
  store_name: z.string().nullable(),
  store_address: z.string().nullable(),
  receipt_date: z.string().nullable(),
  receipt_number: z.string().nullable(),
  total_amount: z.number().nullable(),
  payment_method: z.string().nullable(),
  items: z
    .array(
      z.object({
        description: z.string(),
        quantity: z.number().nullable(),
        unit_price: z.number().nullable(),
        amount: z.number().nullable(),
      }),
    )
    .nullable(),
})

// POST /api/ai-center/analyze - analizuj dokument
export async function POST(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireRowCompanyAccess('whatsapp_messages', __b?.whatsapp_message_id, { write: true })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const body = await request.json()
    const { whatsapp_message_id, analysis_type = 'full' } = body
    // Plik bierzemy z wiadomości w bazie – adres z przeglądarki mógłby wskazać dowolny zasób (przegląd 15.12, F-17)
    const { data: waMsg } = await supabase
      .from('whatsapp_messages')
      .select('stored_file_url, media_url')
      .eq('id', String(whatsapp_message_id ?? ''))
      .eq('company_id', __g.companyId!)
      .maybeSingle()
    const image_url = (waMsg?.stored_file_url as string | null) || (waMsg?.media_url as string | null) || null

    if (!image_url) {
      return NextResponse.json(
        {
          success: false,
          error: 'image_url is required',
        },
        { status: 400 },
      )
    }
    // Dzienny limit AI firmy i limit globalny MiSK
    const budgetLimit = await aiBudgetExceededLimit(__g.companyId)
    if (budgetLimit) {
      return NextResponse.json({ success: false, error: aiBudgetText(budgetLimit) }, { status: 429 })
    }

    // Utwórz rekord analizy ze statusem 'processing'
    const { data: analysisRecord, error: insertError } = await supabase
      .from('ai_document_analysis')
      .insert({
        whatsapp_message_id,
        analysis_type: analysis_type === 'classification' ? 'classification' : 'extraction',
        processing_status: 'processing',
      })
      .select()
      .single()

    if (insertError) {
      console.error('Error creating analysis record:', insertError)
    }

    // Aktualizuj status wiadomości WhatsApp
    if (whatsapp_message_id) {
      await supabase
        .from('whatsapp_messages')
        .update({ ai_analysis_status: 'processing' })
        .eq('id', whatsapp_message_id)
    }

    try {
      // Krok 1: Klasyfikacja dokumentu

      const { output: classification, usage: __usage_classification } = await generateText({
        model: AI_MODELS.visionOpenai,
        maxOutputTokens: 500,
        abortSignal: AbortSignal.timeout(45_000),
        output: Output.object({
          schema: classificationSchema,
        }),
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Analyze this document image and classify it into one of these categories:
- invoice: Faktura VAT, rachunek
- receipt: Paragon fiskalny
- contract: Umowa, aneks do umowy
- bank_statement: Wyciąg bankowy, potwierdzenie przelewu
- payroll: Lista płac, pasek wypłaty
- other: Inny dokument

Provide your classification with confidence score (0-1) and brief reasoning.`,
              },
              {
                type: 'image',
                image: image_url,
              },
            ],
          },
        ],
      })
      await recordAiTokens({
        companyId: __g.companyId,
        source: 'ai-center',
        model: AI_MODELS.visionOpenai,
        usage: __usage_classification,
      })

      // Krok 2: Ekstrakcja danych (jeśli to faktura lub paragon)
      let extractedData = null

      if (analysis_type !== 'classification' && classification) {
        if (classification.document_class === 'invoice') {
          const { output: invoiceData, usage: __usage_invoiceData } = await generateText({
            model: AI_MODELS.visionOpenai,
            maxOutputTokens: 4_000,
            abortSignal: AbortSignal.timeout(60_000),
            output: Output.object({
              schema: invoiceExtractionSchema,
            }),
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `Extract all invoice data from this document image. Include:
- Vendor details (name, NIP, address)
- Invoice number and dates
- All amounts (net, VAT, gross)
- Line items with descriptions, quantities, prices, VAT rates
- Payment information

Format dates as YYYY-MM-DD. Use null for missing values.`,
                  },
                  {
                    type: 'image',
                    image: image_url,
                  },
                ],
              },
            ],
          })
          await recordAiTokens({
            companyId: __g.companyId,
            source: 'ai-center',
            model: AI_MODELS.visionOpenai,
            usage: __usage_invoiceData,
          })

          extractedData = invoiceData
        } else if (classification.document_class === 'receipt') {
          const { output: receiptData, usage: __usage_receiptData } = await generateText({
            model: AI_MODELS.visionOpenai,
            maxOutputTokens: 4_000,
            abortSignal: AbortSignal.timeout(60_000),
            output: Output.object({
              schema: receiptExtractionSchema,
            }),
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `Extract all receipt data from this document image. Include:
- Store name and address
- Receipt date and number
- Total amount
- All purchased items with prices
- Payment method

Format dates as YYYY-MM-DD. Use null for missing values.`,
                  },
                  {
                    type: 'image',
                    image: image_url,
                  },
                ],
              },
            ],
          })
          await recordAiTokens({
            companyId: __g.companyId,
            source: 'ai-center',
            model: AI_MODELS.visionOpenai,
            usage: __usage_receiptData,
          })

          extractedData = receiptData
        }
      }

      // Zapisz wyniki do bazy danych
      const analysisResult = {
        document_class: classification?.document_class,
        confidence: classification?.confidence,
        extracted_data: extractedData
          ? {
              ...extractedData,
              classification_reasoning: classification?.reasoning,
            }
          : {
              classification_reasoning: classification?.reasoning,
            },
        processing_status: 'completed',
        completed_at: new Date().toISOString(),
      }

      if (analysisRecord?.id) {
        await supabase.from('ai_document_analysis').update(analysisResult).eq('id', analysisRecord.id)
      }

      // Aktualizuj wiadomość WhatsApp
      if (whatsapp_message_id) {
        await supabase
          .from('whatsapp_messages')
          .update({
            ai_analysis_status: 'completed',
            ai_document_class: classification?.document_class,
          })
          .eq('id', whatsapp_message_id)
      }

      return NextResponse.json({
        success: true,
        analysis: {
          id: analysisRecord?.id,
          document_class: classification?.document_class,
          confidence: classification?.confidence,
          reasoning: classification?.reasoning,
          extracted_data: extractedData,
        },
      })
    } catch (aiError: any) {
      console.error('AI analysis error:', aiError)

      // Zapisz błąd
      if (analysisRecord?.id) {
        await supabase
          .from('ai_document_analysis')
          .update({
            processing_status: 'failed',
            error_message: aiError.message,
          })
          .eq('id', analysisRecord.id)
      }

      if (whatsapp_message_id) {
        await supabase.from('whatsapp_messages').update({ ai_analysis_status: 'failed' }).eq('id', whatsapp_message_id)
      }

      return NextResponse.json(
        {
          success: false,
          error: `AI analysis failed: ${safeErrorText(aiError.message)}`,
        },
        { status: 500 },
      )
    }
  } catch (error) {
    console.error('Error in analyze API:', error)
    return apiError(500, 'server')
  }
}

// GET /api/ai-center/analyze?message_id=xxx - pobierz wyniki analizy
export async function GET(request: NextRequest) {
  const __g = await requireRowCompanyAccess('whatsapp_messages', new URL(request.url).searchParams.get('message_id'))
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const messageId = searchParams.get('message_id')

    if (!messageId) {
      return NextResponse.json(
        {
          success: false,
          error: 'message_id is required',
        },
        { status: 400 },
      )
    }

    const { data: analysis, error } = await supabase
      .from('ai_document_analysis')
      .select('*')
      .eq('whatsapp_message_id', messageId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single()

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: 'Analysis not found',
        },
        { status: 404 },
      )
    }

    return NextResponse.json({ success: true, analysis })
  } catch (error) {
    console.error('Error fetching analysis:', error)
    return apiError(500, 'server')
  }
}
