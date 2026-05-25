import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DocumentStatus } from '@/lib/types'

// Helper function to convert Twilio URL to proxy URL
function convertTwilioUrlToProxy(url: string | null): string {
  if (!url) return ''
  
  // Check if this is a Twilio URL
  if (url.includes('api.twilio.com')) {
    // Extract the path after api.twilio.com/
    // Example: https://api.twilio.com/2010-04-01/Accounts/XXX/Messages/XXX/Media/XXX
    const twilioPath = url.replace('https://api.twilio.com/', '')
    return `/api/media/${twilioPath}`
  }
  
  return url
}

// GET /api/documents?companyId=xxx - pobierz dokumenty firmy
// GET /api/documents?companyIds=xxx,yyy - pobierz dokumenty wielu firm (dla właściciela/admina)
// GET /api/documents?allCompanies=true - pobierz wszystkie dokumenty (dla księgowej)
export async function GET(request: NextRequest) {
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('companyId')
    const companyIds = searchParams.get('companyIds') // Comma-separated list
    const companyNip = searchParams.get('companyNip')
    const companyName = searchParams.get('companyName')
    const allCompanies = searchParams.get('allCompanies') === 'true'

    // Pobierz dokumenty z tabeli whatsapp_messages
    // Filtruj tylko przychodzące wiadomości
    let query = supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('direction', 'incoming')
      .order('created_at', { ascending: false })

    // Filtruj w zależności od parametrów
    if (allCompanies) {
      // Księgowa widzi wszystkie dokumenty - brak filtrowania po firmie
      console.log('[v0] Fetching ALL documents for accountant view')
    } else if (companyIds) {
      // Właściciel/admin wielu firm - widzi dokumenty wszystkich swoich firm
      const ids = companyIds.split(',').filter(id => id.trim())
      if (ids.length > 0) {
        query = query.in('company_id', ids)
        console.log('[v0] Fetching documents for multiple companies:', ids)
      }
    } else if (companyId) {
      // Pojedyncza firma
      query = query.eq('company_id', companyId)
    } else if (companyName) {
      query = query.ilike('company_name', `%${companyName}%`)
    } else {
      return NextResponse.json(
        { success: false, error: 'Wymagany jest companyId, companyIds, companyName lub allCompanies=true' },
        { status: 400 }
      )
    }

    const { data: whatsappDocs, error: whatsappError } = await query

    if (whatsappError) {
      console.error('[v0] Error fetching whatsapp documents:', whatsappError)
      return NextResponse.json(
        { success: false, error: 'Błąd pobierania dokumentów' },
        { status: 500 }
      )
    }

    // Przekształć wiadomości WhatsApp na format dokumentów
    const documents = (whatsappDocs || []).map(msg => {
      // Prefer stored_file_url (Vercel Blob), fall back to media_url, then try proxy
      let fileUrl = msg.stored_file_url || msg.media_url || ''
      
      // If URL is still a Twilio URL (old records), convert to proxy
      if (fileUrl.includes('api.twilio.com')) {
        fileUrl = convertTwilioUrlToProxy(fileUrl)
      }
      
      // Determine file type from content type
      const isImage = msg.media_content_type?.startsWith('image/')
      const isPdf = msg.media_content_type === 'application/pdf'
      
      // Map to valid DocumentStatus - use 'received' for WhatsApp documents
      const status: DocumentStatus = msg.num_media > 0 ? 'received' : 'received'
      
      return {
        id: msg.id,
        company_id: msg.company_id || companyId,
        file_name: msg.file_name || (msg.media_url ? `Dokument z WhatsApp - ${new Date(msg.created_at).toLocaleDateString('pl-PL')}` : msg.body?.substring(0, 50) || 'Wiadomość WhatsApp'),
        file_url: fileUrl,
        file_type: isImage ? 'image' : (isPdf ? 'pdf' : 'other'),
        media_content_type: msg.media_content_type,
        category: msg.document_type || 'other',
        status,
        extracted_data: msg.extracted_data,
        sender_phone: msg.from_number || msg.user_phone,
        company_name: msg.company_name,
        message_body: msg.body,
        created_at: msg.created_at,
        updated_at: msg.updated_at || msg.created_at,
        source: 'whatsapp',
        has_media: msg.num_media > 0,
      }
    })

    console.log('[v0] Fetched', documents.length, 'documents for company:', companyId || companyName)

    return NextResponse.json({
      success: true,
      documents,
    })

  } catch (error) {
    console.error('[v0] Documents API error:', error)
    return NextResponse.json(
      { success: false, error: 'Wewnętrzny błąd serwera' },
      { status: 500 }
    )
  }
}
