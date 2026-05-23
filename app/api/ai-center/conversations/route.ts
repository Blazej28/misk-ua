import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// GET /api/ai-center/conversations - lista konwersacji
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const status = searchParams.get('status')
    const limit = parseInt(searchParams.get('limit') || '50')
    const offset = parseInt(searchParams.get('offset') || '0')

    // Najpierw sprawdź czy są jakiekolwiek konwersacje
    let { data: conversations, error } = await supabase
      .from('conversations')
      .select('*')
      .order('last_message_at', { ascending: false })
      .limit(limit)
      .range(offset, offset + limit - 1)

    if (error) {
      console.error('[v0] Error fetching conversations:', error)
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    // Jeśli brak konwersacji, utwórz je z istniejących wiadomości WhatsApp
    if (!conversations || conversations.length === 0) {
      await createConversationsFromMessages()
      
      // Pobierz ponownie
      const result = await supabase
        .from('conversations')
        .select('*')
        .order('last_message_at', { ascending: false })
        .limit(limit)
      
      conversations = result.data || []
    }

    // Pobierz dane firm dla konwersacji
    const companyIds = [...new Set(conversations.filter(c => c.company_id).map(c => c.company_id))]
    
    let companiesMap: Record<string, any> = {}
    if (companyIds.length > 0) {
      const { data: companies } = await supabase
        .from('companies')
        .select('id, name, nip')
        .in('id', companyIds)
      
      if (companies) {
        companiesMap = Object.fromEntries(companies.map(c => [c.id, c]))
      }
    }

    // Dołącz dane firm do konwersacji
    const conversationsWithCompanies = conversations.map(conv => ({
      ...conv,
      company: conv.company_id ? companiesMap[conv.company_id] : null
    }))

    return NextResponse.json({
      success: true,
      conversations: conversationsWithCompanies,
      total: conversations.length
    })
  } catch (error) {
    console.error('[v0] Error in conversations API:', error)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}

// Funkcja pomocnicza - tworzy konwersacje z istniejących wiadomości
async function createConversationsFromMessages() {
  try {
    // Pobierz unikalne numery telefonów z wiadomości
    const { data: messages, error } = await supabase
      .from('whatsapp_messages')
      .select('from_number, to_number, company_id, company_name, user_name, body, created_at, direction')
      .order('created_at', { ascending: false })

    if (error || !messages || messages.length === 0) {
      return
    }

    // Grupuj wiadomości po numerze kontaktu (from_number dla incoming)
    const contactsMap = new Map<string, {
      phone: string
      company_id: string | null
      contact_name: string | null
      last_message: string
      last_message_at: string
      count: number
    }>()

    for (const msg of messages) {
      // Dla incoming - kontakt to from_number, dla outgoing - to_number
      const contactPhone = msg.direction === 'incoming' ? msg.from_number : msg.to_number
      
      if (!contactPhone) continue

      const existing = contactsMap.get(contactPhone)
      if (!existing) {
        contactsMap.set(contactPhone, {
          phone: contactPhone,
          company_id: msg.company_id,
          contact_name: msg.user_name,
          last_message: msg.body?.substring(0, 100) || (msg.direction === 'incoming' ? 'Załącznik' : 'Wysłano wiadomość'),
          last_message_at: msg.created_at,
          count: 1
        })
      } else {
        existing.count++
        // Aktualizuj company_id jeśli nie było
        if (!existing.company_id && msg.company_id) {
          existing.company_id = msg.company_id
        }
        if (!existing.contact_name && msg.user_name) {
          existing.contact_name = msg.user_name
        }
      }
    }

    // Utwórz konwersacje
    const conversationsToInsert = Array.from(contactsMap.values()).map(contact => ({
      contact_phone: contact.phone,
      contact_name: contact.contact_name,
      company_id: contact.company_id,
      last_message_preview: contact.last_message,
      last_message_at: contact.last_message_at,
      unread_count: contact.count, // Na start wszystkie jako nieprzeczytane
      status: 'active'
    }))

    if (conversationsToInsert.length > 0) {
      const { data: inserted, error: insertError } = await supabase
        .from('conversations')
        .insert(conversationsToInsert)
        .select()

      if (insertError) {
        console.error('[v0] Error creating conversations:', insertError)
      } else {
        console.log('[v0] Created', inserted?.length, 'conversations from messages')
        
        // Przypisz conversation_id do wiadomości
        if (inserted) {
          for (const conv of inserted) {
            await supabase
              .from('whatsapp_messages')
              .update({ conversation_id: conv.id })
              .or(`from_number.eq.${conv.contact_phone},to_number.eq.${conv.contact_phone}`)
          }
        }
      }
    }
  } catch (error) {
    console.error('[v0] Error in createConversationsFromMessages:', error)
  }
}

// POST /api/ai-center/conversations - utwórz nową konwersację
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { contact_phone, contact_name, company_id } = body

    if (!contact_phone) {
      return NextResponse.json({ success: false, error: 'contact_phone is required' }, { status: 400 })
    }

    // Sprawdź czy konwersacja już istnieje
    const { data: existing } = await supabase
      .from('conversations')
      .select('id')
      .eq('contact_phone', contact_phone)
      .single()

    if (existing) {
      return NextResponse.json({ success: true, conversation: existing, message: 'Conversation already exists' })
    }

    // Utwórz nową konwersację
    const { data: conversation, error } = await supabase
      .from('conversations')
      .insert({
        contact_phone,
        contact_name,
        company_id,
        status: 'active'
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, conversation })
  } catch (error) {
    console.error('[v0] Error creating conversation:', error)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}
