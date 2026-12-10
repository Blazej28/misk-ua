import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DocumentStatus } from '@/lib/types'
import { requireCompanyAccess, requireUser, companyIdsWithView } from '@/lib/auth/company-access'
import { whatsappDisplayFileName } from '@/lib/whatsapp/display-name'
import { canSeeOthersWhatsApp, ownWhatsAppPhones } from '@/lib/whatsapp/visibility'

// GET /api/documents?companyId=xxx - pobierz dokumenty firmy
// GET /api/documents?companyIds=xxx,yyy - pobierz dokumenty wielu firm (dla właściciela/admina)
// GET /api/documents?allCompanies=true - dokumenty wszystkich firm, w których użytkownik jest członkiem
//   (także superadmin dostaje tylko swoje firmy; cudza firma tylko przez companyId po wejściu w nią)
export async function GET(request: NextRequest) {
  const __u = await requireUser()
  if (__u.error) return __u.error
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('companyId')
    const companyIds = searchParams.get('companyIds') // Comma-separated list
    const companyNip = searchParams.get('companyNip')
    const companyName = searchParams.get('companyName')
    const allCompanies = searchParams.get('allCompanies') === 'true'

    // Pobierz dokumenty z tabeli whatsapp_messages
    // Filtruj tylko przychodzące wiadomości z plikiem. Zwykłe rozmowy z MiSKĄ
    // (sam tekst) są w zakładce WhatsApp, nie w dokumentach.
    let query = supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('direction', 'incoming')
      .or('num_media.gt.0,media_url.not.is.null,stored_file_url.not.is.null')
      // Plik zapisany jako dokument jest na liście z tabeli documents (z pełnym menu: Usuń, Przenieś…).
      // Gdy dokument przeniesiono do innej firmy albo usunięto, wiadomość nie wraca na listę.
      .is('document_id', null)
      .order('created_at', { ascending: false })

    // Filtruj w zależności od parametrów
    // Bezpieczeństwo: zawsze tylko firmy, do których użytkownik ma dostęp
    // (wcześniej allCompanies=true i companyName pokazywały dokumenty wszystkich firm)
    // Tylko firmy, w których osoba widzi dokumenty (np. rola Kadry i Pracownik – nie)
    const myCompanyIds = await companyIdsWithView(__u.user, 'documents') // null = superadmin
    if (allCompanies) {
      // Widok „wszystkie moje firmy”: tylko firmy z członkostwem, również dla superadmina
      const memberIds = myCompanyIds ?? (await companyIdsWithView(__u.user, 'documents', { membersOnly: true })) ?? []
      query = query.in('company_id', memberIds)
    } else if (companyIds) {
      const requested = companyIds.split(',').map(id => id.trim()).filter(Boolean)
      const ids = myCompanyIds ? requested.filter(id => myCompanyIds.includes(id)) : requested
      query = query.in('company_id', ids)
    } else if (companyId) {
      const g = await requireCompanyAccess(companyId, { view: 'documents' })
      if (g.error) return g.error
      query = query.eq('company_id', companyId)
    } else if (companyName) {
      query = query.ilike('company_name', `%${companyName.replace(/[\\%_]/g, c => '\\' + c)}%`)
      if (myCompanyIds) query = query.in('company_id', myCompanyIds)
    } else {
      return NextResponse.json(
        { success: false, error: 'Wymagany jest companyId, companyIds, companyName lub allCompanies=true' },
        { status: 400 }
      )
    }

    // Prywatność rozmów z MiSKĄ: plik z cudzej rozmowy WhatsApp (np. pracownika) i tak się nie otworzy
    // (/api/files), więc na liście są tylko wiadomości z własnego numeru – chyba że superadmin poza firmą.
    // Pliki z WhatsApp zapisane w Dokumentach firmy (tabela documents) widzi każdy z dostępem do dokumentów.
    const seeOthers = companyId ? await canSeeOthersWhatsApp(__u.user.id, __u.user.role === 'super_admin', companyId) : false
    if (!seeOthers) {
      const phones = await ownWhatsAppPhones(__u.user.id)
      query = phones.length ? query.in('user_phone', phones) : query.eq('user_phone', '__brak__')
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
      // Plik z prywatnego magazynu (stored_file_url), a gdy go brak – media_url
      const fileUrl = msg.stored_file_url || msg.media_url || ''
      
      // Determine file type from content type
      const isImage = msg.media_content_type?.startsWith('image/')
      const isPdf = msg.media_content_type === 'application/pdf'
      
      // Map to valid DocumentStatus - use 'received' for WhatsApp documents
      const status: DocumentStatus = msg.num_media > 0 ? 'received' : 'received'
      
      return {
        id: msg.id,
        company_id: msg.company_id || companyId,
        file_name: whatsappDisplayFileName(msg) || msg.body?.substring(0, 50) || 'Wiadomość WhatsApp',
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
