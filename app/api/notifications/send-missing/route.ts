import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import twilio from 'twilio'
import { requireCompanyAccess, requireStaff } from '@/lib/auth/company-access'

// Initialize Twilio client
const getTwilioClient = () => {
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  
  if (!accountSid || !authToken) {
    throw new Error('Twilio credentials not configured')
  }
  
  return twilio(accountSid, authToken)
}

interface MissingDocument {
  id: string
  description: string
  missing_type: string
}

interface Recipient {
  user_id: string
  user_name: string
  phone?: string
  email?: string
  whatsapp_number?: string
  notification_email?: string
  receives_whatsapp_notifications: boolean
  receives_panel_notifications: boolean
  is_primary_contact: boolean
}

// POST /api/notifications/send-missing
// Wysyła listę brakujących dokumentów do wybranych odbiorców
export async function POST(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id)
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const { 
      company_id, 
      month, 
      missing_documents, 
      channel = 'both' // 'whatsapp' | 'panel' | 'both'
    } = await request.json()
    const sent_by_user_id = __u.user.id

    if (!company_id || !month || !missing_documents || !sent_by_user_id) {
      return NextResponse.json(
        { error: 'Missing required fields: company_id, month, missing_documents, sent_by_user_id' },
        { status: 400 }
      )
    }

    // 1. Pobierz informacje o firmie
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, name')
      .eq('id', company_id)
      .single()

    if (companyError || !company) {
      return NextResponse.json(
        { error: 'Company not found' },
        { status: 404 }
      )
    }

    // 2. Znajdź odbiorców powiadomień według priorytetu
    const { data: companyUsers, error: usersError } = await supabase
      .from('company_users')
      .select(`
        id,
        user_id,
        roles,
        receives_whatsapp_notifications,
        receives_panel_notifications,
        is_primary_contact,
        whatsapp_number,
        notification_email,
        can_receive_missing_notifications,
        users (
          id,
          name,
          email,
          phone
        )
      `)
      .eq('company_id', company_id)
      .eq('can_receive_missing_notifications', true)

    if (usersError) {
      console.error('[v0] Error fetching company users:', usersError)
      return NextResponse.json(
        { error: 'Failed to fetch recipients' },
        { status: 500 }
      )
    }

    // Mapuj na listę odbiorców
    const allRecipients: Recipient[] = (companyUsers || []).map((cu: any) => ({
      user_id: cu.user_id,
      user_name: cu.users?.name || 'Nieznany',
      phone: cu.users?.phone,
      email: cu.users?.email,
      whatsapp_number: cu.whatsapp_number,
      notification_email: cu.notification_email,
      receives_whatsapp_notifications: cu.receives_whatsapp_notifications || false,
      receives_panel_notifications: cu.receives_panel_notifications ?? true,
      is_primary_contact: cu.is_primary_contact || false,
    }))

    // 3. Wybierz odbiorców według priorytetu
    let recipients: Recipient[] = []
    
    // Priorytet 1: Główny kontakt
    const primaryContacts = allRecipients.filter(r => r.is_primary_contact)
    if (primaryContacts.length > 0) {
      recipients = primaryContacts
    } else {
      // Priorytet 2: Wszyscy z uprawnieniem can_receive_missing_notifications
      recipients = allRecipients
    }

    if (recipients.length === 0) {
      return NextResponse.json(
        { error: 'No recipients configured for this company. Please set up notification recipients in user permissions.' },
        { status: 400 }
      )
    }

    // 4. Przygotuj treść wiadomości
    const missingList = (missing_documents as MissingDocument[])
      .map((doc, i) => `${i + 1}. ${doc.description}`)
      .join('\n')
    
    const messageBody = `Dzien dobry!\n\nPrzypominamy o brakujacych dokumentach dla firmy ${company.name} za miesiac ${month}:\n\n${missingList}\n\nProsimy o dostarczenie dokumentow mozliwie szybko. Mozna je wyslac przez WhatsApp lub dodac w panelu klienta.\n\nPozdrawiamy,\nMiSKA – Moja Interaktywna Super Ksiegowa AI`

    const results: {
      whatsapp: { sent: number; failed: number; messages: string[] }
      panel: { sent: number; failed: number }
    } = {
      whatsapp: { sent: 0, failed: 0, messages: [] },
      panel: { sent: 0, failed: 0 }
    }

    // 5. Zapisz historię wysyłki
    const { data: notificationHistory, error: historyError } = await supabase
      .from('notification_history')
      .insert({
        company_id,
        sent_by_user_id,
        month,
        missing_documents,
        channel,
        status: 'sent'
      })
      .select()
      .single()

    if (historyError) {
      console.error('[v0] Error saving notification history:', historyError)
    }

    // 6. Wyślij powiadomienia WhatsApp
    if (channel === 'whatsapp' || channel === 'both') {
      const whatsappRecipients = recipients.filter(r => 
        r.receives_whatsapp_notifications && 
        (r.whatsapp_number || r.phone)
      )

      for (const recipient of whatsappRecipients) {
        const phoneNumber = recipient.whatsapp_number || recipient.phone
        if (!phoneNumber) continue

        try {
          const client = getTwilioClient()
          const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER

          if (!fromNumber) {
            results.whatsapp.failed++
            results.whatsapp.messages.push(`Brak skonfigurowanego numeru WhatsApp`)
            continue
          }

          const toWhatsApp = phoneNumber.startsWith('whatsapp:') ? phoneNumber : `whatsapp:${phoneNumber}`
          const fromWhatsApp = fromNumber.startsWith('whatsapp:') ? fromNumber : `whatsapp:${fromNumber}`

          const message = await client.messages.create({
            from: fromWhatsApp,
            to: toWhatsApp,
            body: messageBody,
          })

          // Zapisz wiadomość w bazie
          await supabase.from('whatsapp_messages').insert({
            message_sid: message.sid,
            from_number: fromWhatsApp,
            to_number: toWhatsApp,
            body: messageBody,
            direction: 'outgoing',
            status: message.status,
            company_id,
            user_phone: phoneNumber,
            user_name: recipient.user_name,
          })

          results.whatsapp.sent++
          console.log(`[v0] WhatsApp sent to ${recipient.user_name}: ${message.sid}`)

        } catch (error) {
          console.error(`[v0] WhatsApp error for ${recipient.user_name}:`, error)
          results.whatsapp.failed++
          results.whatsapp.messages.push(`Błąd wysyłki do ${recipient.user_name}`)
        }
      }
    }

    // 7. Utwórz powiadomienia w panelu
    if (channel === 'panel' || channel === 'both') {
      const panelRecipients = recipients.filter(r => r.receives_panel_notifications)

      for (const recipient of panelRecipients) {
        try {
          await supabase.from('client_notifications').insert({
            company_id,
            user_id: recipient.user_id,
            title: `Brakujące dokumenty za ${month}`,
            body: `Prosimy o dostarczenie ${(missing_documents as MissingDocument[]).length} brakujących dokumentów.`,
            type: 'missing_documents',
            status: 'unread',
            metadata: {
              month,
              missing_documents,
              notification_history_id: notificationHistory?.id,
            },
            notification_history_id: notificationHistory?.id,
          })

          results.panel.sent++
          console.log(`[v0] Panel notification created for ${recipient.user_name}`)

        } catch (error) {
          console.error(`[v0] Panel notification error for ${recipient.user_name}:`, error)
          results.panel.failed++
        }
      }
    }

    return NextResponse.json({
      success: true,
      company: company.name,
      month,
      recipients: recipients.map(r => r.user_name),
      results,
      notification_history_id: notificationHistory?.id,
    })

  } catch (error) {
    console.error('[v0] Send missing notification error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to send notification' },
      { status: 500 }
    )
  }
}

// GET /api/notifications/send-missing?company_id=xxx
// Pobiera listę potencjalnych odbiorców
export async function GET(request: NextRequest) {
  const __u = await requireStaff()
  if (__u.error) return __u.error
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'))
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const company_id = searchParams.get('company_id')

  if (!company_id) {
    return NextResponse.json(
      { error: 'Missing company_id parameter' },
      { status: 400 }
    )
  }

  try {
    const { data: companyUsers, error } = await supabase
      .from('company_users')
      .select(`
        id,
        user_id,
        roles,
        receives_whatsapp_notifications,
        receives_panel_notifications,
        is_primary_contact,
        whatsapp_number,
        notification_email,
        can_receive_missing_notifications,
        users (
          id,
          name,
          email,
          phone
        )
      `)
      .eq('company_id', company_id)
      .eq('can_receive_missing_notifications', true)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const recipients = (companyUsers || []).map((cu: any) => ({
      user_id: cu.user_id,
      user_name: cu.users?.name || 'Nieznany',
      email: cu.notification_email || cu.users?.email,
      phone: cu.whatsapp_number || cu.users?.phone,
      receives_whatsapp: cu.receives_whatsapp_notifications,
      receives_panel: cu.receives_panel_notifications,
      is_primary_contact: cu.is_primary_contact,
    }))

    return NextResponse.json({
      recipients,
      has_whatsapp_recipients: recipients.some((r: any) => r.receives_whatsapp && r.phone),
      has_panel_recipients: recipients.some((r: any) => r.receives_panel),
    })

  } catch (error) {
    console.error('[v0] Get recipients error:', error)
    return NextResponse.json(
      { error: 'Failed to get recipients' },
      { status: 500 }
    )
  }
}
