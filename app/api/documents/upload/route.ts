import { putPrivateFile } from '@/lib/storage/private-blob'
import { type NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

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
    const file = formData.get('file') as File | null
    const companyId = formData.get('companyId') as string | null
    const documentName = formData.get('documentName') as string | null
    const documentType = formData.get('documentType') as string | null
    const description = formData.get('description') as string | null
    const uploadedBy = formData.get('uploadedBy') as string | null
    const month = formData.get('month') as string | null

    // Validate required fields
    if (!file) {
      return NextResponse.json(
        { success: false, error: 'Wybierz plik przed dodaniem dokumentu.' },
        { status: 400 }
      )
    }

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Brakuje aktywnej firmy. Wybierz firmę i spróbuj ponownie.' },
        { status: 400 }
      )
    }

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
    const now = new Date()
    const year = now.getFullYear()
    const monthNum = String(now.getMonth() + 1).padStart(2, '0')
    const timestamp = Date.now()
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const storagePath = `documents/${companyId}/${year}/${monthNum}/${timestamp}-${safeFileName}`

    console.log('[documents] selected file', {
      name: file.name,
      size: file.size,
      type: file.type
    })

    // Upload to Vercel Blob
    let blob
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

    // Insert record into database
    try {
      const documentRecord = {
        company_id: companyId,
        file_name: documentName || file.name,
        original_file_name: file.name,
        document_type: documentType || 'other',
        description: description || null,
        file_path: storagePath,
        file_url: blob.url,
        mime_type: file.type,
        file_size: file.size,
        status: 'received',
        uploaded_by: uploadedBy || null,
        month: month || `${year}-${monthNum}`,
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
        
        // Try to clean up the uploaded file
        try {
          const { del } = await import('@vercel/blob')
          await del(blob.pathname)
          console.log('[documents] cleaned up orphaned file after db error')
        } catch (cleanupError) {
          console.error('[documents] failed to cleanup orphaned file', cleanupError)
        }
        
        return NextResponse.json(
          { success: false, error: 'Nie udało się zapisać dokumentu w bazie.' },
          { status: 500 }
        )
      }

      console.log('[documents] database insert success', {
        documentId: insertedDocument?.id
      })

      return NextResponse.json({
        success: true,
        document: insertedDocument,
        message: 'Dokument został dodany.'
      })
      
    } catch (dbError) {
      console.error('[documents] database insert error', dbError)
      
      // Try to clean up the uploaded file
      try {
        const { del } = await import('@vercel/blob')
        await del(blob.pathname)
      } catch (cleanupError) {
        console.error('[documents] failed to cleanup orphaned file', cleanupError)
      }
      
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
