import { putPrivateFile } from '@/lib/storage/private-blob'
import { type NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { DOCUMENT_TYPES, parseAmount, parseDate, projectInCompany } from '@/lib/documents/payment'
import { analyzeDocument, type DocumentAnalysis } from '@/lib/documents/analyze'
import { taxAuthorityFromText } from '@/lib/taxes/classify'

// Odczyt dokumentu przez AI (czy dotyczy firmy, ZUS / urząd) trwa zwykle kilka–kilkanaście sekund
export const maxDuration = 60

// Max file size: 15MB
const MAX_FILE_SIZE = 15 * 1024 * 1024

// Allowed MIME types
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
  'text/csv',
  'application/msword', // .doc
  'application/vnd.ms-excel', // .xls
]

export async function POST(request: NextRequest) {
  const __fd = await request.clone().formData().catch(() => null)
  const __g = await requireCompanyAccess((__fd?.get('companyId') as string | null) ?? null, { permission: 'documents' })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const formData = await request.formData()
    const rawFile = formData.get('file')
    const file = rawFile instanceof File && rawFile.size > 0 ? rawFile : null
    const companyId = formData.get('companyId') as string | null
    const text = (k: string, max = 500) => {
      const v = formData.get(k)
      return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
    }
    const documentName = text('documentName', 200)
    const rawType = text('documentType', 40)
    const documentType = rawType && (DOCUMENT_TYPES as readonly string[]).includes(rawType) ? rawType : 'other'
    const description = text('description', 5000)
    const month = text('month', 7)
    const counterparty = text('counterparty', 300)
    const projectId = text('projectId', 64)
    const amount = parseAmount(formData.get('amount'))
    const currency = (text('currency', 3) ?? 'PLN').toUpperCase()
    const docDate = parseDate(formData.get('docDate'))

    // Notatka może być bez pliku; pozostałe dokumenty wymagają pliku
    if (!file && documentType !== 'note') {
      return NextResponse.json(
        { success: false, error: 'Wybierz plik przed dodaniem dokumentu.' },
        { status: 400 }
      )
    }
    if (!file && !documentName && !description) {
      return NextResponse.json({ success: false, error: 'Wpisz tytuł albo treść notatki.' }, { status: 400 })
    }
    if (Number.isNaN(amount)) {
      return NextResponse.json({ success: false, error: 'Nieprawidłowa kwota.' }, { status: 400 })
    }
    if (docDate === undefined) {
      return NextResponse.json({ success: false, error: 'Nieprawidłowa data dokumentu.' }, { status: 400 })
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      return NextResponse.json({ success: false, error: 'Nieprawidłowa waluta.' }, { status: 400 })
    }

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Brakuje aktywnej firmy. Wybierz firmę i spróbuj ponownie.' },
        { status: 400 }
      )
    }

    if (projectId && !(await projectInCompany(projectId, companyId))) {
      return NextResponse.json({ success: false, error: 'Ten projekt nie należy do wybranej firmy.' }, { status: 400 })
    }

    // Polisa: opcjonalnie od razu wpis w „Moje polisy” (wymaga uprawnienia do finansów)
    const addPolicy = documentType === 'policy' && formData.get('addToPolicies') === '1'
    const policy = addPolicy
      ? {
          policy_number: text('policyNumber', 100),
          insurer_name: text('insurerName', 200) ?? counterparty,
          start_date: parseDate(formData.get('policyStart')),
          end_date: parseDate(formData.get('policyEnd')),
        }
      : null
    if (policy) {
      if (!__g.access.permissions.includes('finance')) {
        return NextResponse.json({ success: false, error: 'Nie masz uprawnień do „Moje polisy”. Odznacz dodawanie polisy.' }, { status: 403 })
      }
      if (!policy.policy_number || !policy.insurer_name || !policy.start_date || !policy.end_date) {
        return NextResponse.json({ success: false, error: 'Do „Moje polisy” podaj numer polisy, ubezpieczyciela i okres ochrony.' }, { status: 400 })
      }
      if (policy.end_date < policy.start_date) {
        return NextResponse.json({ success: false, error: 'Koniec ochrony nie może być przed jej początkiem.' }, { status: 400 })
      }
    }

    const now = new Date()
    const year = now.getFullYear()
    const monthNum = String(now.getMonth() + 1).padStart(2, '0')
    let blob: { pathname: string; url: string } | null = null
    let storagePath: string | null = null

    if (file) {
    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, error: 'Plik jest za duży. Maksymalny rozmiar to 15 MB.' },
        { status: 400 }
      )
    }

    // Validate MIME type
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      return NextResponse.json(
        { success: false, error: 'Ten typ pliku nie jest obsługiwany.' },
        { status: 400 }
      )
    }

    // Create storage path
    const timestamp = Date.now()
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    storagePath = `documents/${companyId}/${year}/${monthNum}/${timestamp}-${safeFileName}`

    console.log('[documents] selected file', {
      name: file.name,
      size: file.size,
      type: file.type
    })

    // Upload to Vercel Blob
    try {
      // Store jest prywatny: plik oddaje /api/files/... po sprawdzeniu dostępu do firmy
      blob = await putPrivateFile(storagePath, file, file.type)
      
      console.log('[documents] upload success', {
        path: storagePath,
        url: blob.url
      })
    } catch (uploadError) {
      console.error('[documents] upload error', uploadError)
      return NextResponse.json(
        { success: false, error: 'Nie udało się przesłać pliku.' },
        { status: 500 }
      )
    }
    }

    // Czy dokument dotyczy tej firmy i czy to ZUS / urząd (plik czyta AI; notatka tylko po tekście)
    let analysis: DocumentAnalysis | null = null
    if (file) {
      const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
      analysis = await analyzeDocument({
        file: { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, name: file.name },
        company: { name: company?.name ?? '', nip: company?.nip ?? null },
        hint: [documentName, description, counterparty],
      })
    }
    const taxAuthority = analysis ? analysis.authority : taxAuthorityFromText(documentName, description, counterparty)
    const finalAmount = amount ?? analysis?.amount ?? null

    const cleanup = async () => {
      if (!blob) return
      try {
        const { del } = await import('@vercel/blob')
        await del(blob.pathname)
      } catch (cleanupError) {
        console.error('[documents] failed to cleanup orphaned file', cleanupError)
      }
    }

    // Insert record into database
    try {
      const documentRecord = {
        company_id: companyId,
        file_name: documentName || file?.name || 'Notatka',
        original_file_name: file?.name ?? null,
        document_type: documentType,
        description: description,
        file_path: storagePath,
        file_url: blob?.url ?? null,
        mime_type: file?.type ?? null,
        file_size: file?.size ?? null,
        status: 'received',
        uploaded_by: __g.access.user.id,
        month: month || (docDate ? docDate.slice(0, 7) : `${year}-${monthNum}`),
        project_id: projectId,
        // Puste pola uzupełnia odczyt AI (pomaga w podpowiedziach płatności)
        amount: finalAmount,
        currency: finalAmount === null ? null : amount !== null ? currency : analysis?.currency ?? currency,
        doc_date: docDate ?? analysis?.date ?? null,
        counterparty: counterparty ?? analysis?.counterparty ?? null,
        verification_status: analysis?.verification ?? null,
        verification_note: analysis?.note ?? null,
        tax_authority: taxAuthority,
        ai_invoice_number: analysis?.number ?? null,
        ai_issue_date: analysis?.date ?? null,
        ai_contractor_nip: analysis?.counterpartyNip ?? null,
        ai_contractor_name: analysis?.counterparty ?? null,
        ai_gross_amount: analysis?.amount ?? null,
        ai_currency: analysis?.currency ?? null,
        ai_confidence: analysis?.confidence ?? null,
        is_test_data: false,
        test_batch_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const { data: insertedDocument, error: dbError } = await supabase
        .from('documents')
        .insert(documentRecord)
        .select()
        .single()

      if (dbError) {
        console.error('[documents] database insert error', dbError)
        
        await cleanup()
        
        return NextResponse.json(
          { success: false, error: 'Nie udało się zapisać dokumentu w bazie.' },
          { status: 500 }
        )
      }

      console.log('[documents] database insert success', {
        documentId: insertedDocument?.id
      })

      // Wpis w „Moje polisy” powiązany z dokumentem
      let policyWarning: string | null = null
      if (policy && insertedDocument) {
        const today = new Date().toISOString().slice(0, 10)
        const { data: pol, error: polError } = await supabase
          .from('insurance_policies')
          .insert({
            company_id: companyId,
            policy_number: policy.policy_number,
            policy_type: 'other',
            status: policy.end_date! < today ? 'expired' : 'active',
            insurer_name: policy.insurer_name,
            start_date: policy.start_date,
            end_date: policy.end_date,
            premium_amount: amount !== null ? Math.abs(amount) : 0,
            premium_frequency: 'annual',
            document_url: blob?.url ?? null,
            notes: description,
            source: 'upload',
            created_by: __g.access.user.id,
          })
          .select('id')
          .single()
        if (polError || !pol) {
          console.error('[documents] policy insert error', polError)
          policyWarning = 'Dokument zapisany, ale nie udało się dodać polisy do „Moje polisy”.'
        } else {
          await supabase.from('documents').update({ insurance_policy_id: pol.id }).eq('id', insertedDocument.id)
          insertedDocument.insurance_policy_id = pol.id
        }
      }

      return NextResponse.json({
        success: true,
        document: insertedDocument,
        warning: policyWarning,
        message: 'Dokument został dodany.'
      })
      
    } catch (dbError) {
      console.error('[documents] database insert error', dbError)
      
      await cleanup()
      
      return NextResponse.json(
        { success: false, error: 'Nie udało się zapisać dokumentu w bazie.' },
        { status: 500 }
      )
    }

  } catch (error) {
    console.error('[documents] API error:', error)
    return NextResponse.json(
      { success: false, error: 'Wewnętrzny błąd serwera' },
      { status: 500 }
    )
  }
}
