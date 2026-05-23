import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

const supabase = createClient(supabaseUrl, supabaseServiceKey)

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
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('companyId')
    const companyNip = searchParams.get('companyNip')
    const companyName = searchParams.get('companyName')

    if (!companyId && !companyNip && !companyName) {
      return NextResponse.json(
        { success: false, error: 'Wymagany jest companyId, companyNip lub companyName' },
        { status: 400 }
      )
    }

    // Pobierz dokumenty z tabeli whatsapp_messages
    // Filtruj tylko przychodzące wiadomości z załącznikami (media_url)
    let query = supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('direction', 'incoming')
      .order('created_at', { ascending: false })

    // Filtruj po company_id lub company_name
    if (companyId) {
      query = query.eq('company_id', companyId)
    } else if (companyName) {
      query = query.ilike('company_name', `%${companyName}%`)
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
      
      return {
        id: msg.id,
        company_id: msg.company_id || companyId,
        file_name: msg.file_name || (msg.media_url ? `Dokument z WhatsApp - ${new Date(msg.created_at).toLocaleDateString('pl-PL')}` : msg.body?.substring(0, 50) || 'Wiadomość WhatsApp'),
        file_url: fileUrl,
        file_type: isImage ? 'image' : (isPdf ? 'pdf' : 'other'),
        media_content_type: msg.media_content_type,
        category: msg.document_type || 'other',
        status: msg.num_media > 0 ? 'received_from_whatsapp' : 'pending',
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
