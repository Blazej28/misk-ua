import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import twilio from 'twilio'
import { requireUser, companyIdsForUser } from '@/lib/auth/company-access'

// Initialize Twilio client
const getTwilioClient = () => {
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  
  if (!accountSid || !authToken) {
    throw new Error('Twilio credentials not configured')
  }
  
  return twilio(accountSid, authToken)
}

// Send WhatsApp message
export async function POST(request: NextRequest) {
  {
    // Wysłać wiadomość można tylko do numeru z rozmowy firmy, do której użytkownik ma dostęp
    const __u = await requireUser()
    if (__u.error) return __u.error
    const __b = await request.clone().json().catch(() => ({}))
    const __to = String(__b?.to ?? '')
    const __wa = __to.startsWith('whatsapp:') ? __to : `whatsapp:${__to}`
    const __ids = await companyIdsForUser(__u.user)
    if (__ids !== null) {
      const { data: __hit } = __ids.length
        ? await createServiceRoleClient()
            .from('whatsapp_messages')
            .select('id')
            .in('company_id', __ids)
            .or(`from_number.eq."${__wa.replace(/"/g, '')}",to_number.eq."${__wa.replace(/"/g, '')}"`)
            .limit(1)
        : { data: [] }
      if (!__hit || __hit.length === 0) {
        return NextResponse.json({ error: 'Brak dostępu do tego numeru' }, { status: 403 })
      }
    }
  }
  try {
    const { to, message, mediaUrl } = await request.json()
    
    if (!to || !message) {
      return NextResponse.json(
        { error: 'Missing required fields: to, message' },
        { status: 400 }
      )
    }
    
    const client = getTwilioClient()
    const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER
    
    if (!fromNumber) {
      return NextResponse.json(
        { error: 'TWILIO_WHATSAPP_NUMBER not configured' },
        { status: 500 }
      )
    }
    
    // Format phone number for WhatsApp
    const toWhatsApp = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
    const fromWhatsApp = fromNumber.startsWith('whatsapp:') ? fromNumber : `whatsapp:${fromNumber}`
    
    // Build message options
    const messageOptions: {
      from: string
      to: string
      body: string
      mediaUrl?: string[]
    } = {
      from: fromWhatsApp,
      to: toWhatsApp,
      body: message,
    }
    
    // Add media if provided (e.g., sending a document back)
    if (mediaUrl) {
      messageOptions.mediaUrl = [mediaUrl]
    }
    
    const result = await client.messages.create(messageOptions)
    
    console.log('[v0] WhatsApp message sent:', {
      sid: result.sid,
      to: to,
      status: result.status
    })
    
    return NextResponse.json({
      success: true,
      messageSid: result.sid,
      status: result.status
    })
    
  } catch (error) {
    console.error('[v0] WhatsApp send error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to send message' },
      { status: 500 }
    )
  }
}

// Get message status
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const messageSid = searchParams.get('messageSid')
  
  if (!messageSid) {
    return NextResponse.json(
      { error: 'Missing messageSid parameter' },
      { status: 400 }
    )
  }
  
  try {
    const client = getTwilioClient()
    const message = await client.messages(messageSid).fetch()
    
    return NextResponse.json({
      sid: message.sid,
      status: message.status,
      errorCode: message.errorCode,
      errorMessage: message.errorMessage
    })
  } catch (error) {
    console.error('[v0] WhatsApp status error:', error)
    return NextResponse.json(
      { error: 'Failed to get message status' },
      { status: 500 }
    )
  }
}
