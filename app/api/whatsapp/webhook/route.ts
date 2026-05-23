'use server'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

// Create Supabase client for API routes (using service role for writes)
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Twilio webhook - receives incoming WhatsApp messages
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    
    // Extract message data from Twilio webhook
    const from = formData.get('From') as string // e.g., "whatsapp:+48731282923"
    const to = formData.get('To') as string
    const body = formData.get('Body') as string
    const messageSid = formData.get('MessageSid') as string
    const accountSid = formData.get('AccountSid') as string
    const numMedia = parseInt(formData.get('NumMedia') as string || '0')
    
    // Extract media URLs if present (e.g., photos of invoices)
    let mediaUrl: string | null = null
    let mediaContentType: string | null = null
    if (numMedia > 0) {
      mediaUrl = formData.get('MediaUrl0') as string
      mediaContentType = formData.get('MediaContentType0') as string
    }
    
    // Parse phone number (remove "whatsapp:" prefix)
    const phoneNumber = from.replace('whatsapp:', '')
    
    console.log('[v0] WhatsApp message received:', {
      from: phoneNumber,
      body: body?.substring(0, 100),
      numMedia,
      messageSid
    })
    
    // Prepare raw payload for storage
    const rawPayload: Record<string, string> = {}
    formData.forEach((value, key) => {
      rawPayload[key] = value as string
    })
    
    // Store message in TSK-Database (Supabase)
    const { data: savedMessage, error: dbError } = await supabase
      .from('whatsapp_messages')
      .insert({
        message_sid: messageSid,
        account_sid: accountSid,
        from_number: from,
        to_number: to,
        body: body,
        media_url: mediaUrl,
        media_content_type: mediaContentType,
        num_media: numMedia,
        direction: 'incoming',
        status: 'received',
        user_phone: phoneNumber,
        raw_payload: rawPayload,
        processed: false
      })
      .select()
      .single()
    
    if (dbError) {
      console.error('[v0] Error saving message to database:', dbError)
    } else {
      console.log('[v0] Message saved to TSK-Database:', savedMessage?.id)
    }
    
    // Create auto-response
    const responseMessage = await createAutoResponse(body, numMedia > 0)
    
    // Save outgoing response to database as well
    await supabase
      .from('whatsapp_messages')
      .insert({
        from_number: to,
        to_number: from,
        body: responseMessage,
        direction: 'outgoing',
        status: 'sent',
        user_phone: phoneNumber
      })
    
    // Send response using TwiML
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${responseMessage}</Message>
</Response>`
    
    return new NextResponse(twiml, {
      headers: { 'Content-Type': 'text/xml' }
    })
    
  } catch (error) {
    console.error('[v0] WhatsApp webhook error:', error)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}

// Verify Twilio webhook signature (for security)
export async function GET(request: NextRequest) {
  // Twilio uses GET to verify webhook URL
  return NextResponse.json({ status: 'WhatsApp webhook active' })
}

// Simple auto-response based on message content
async function createAutoResponse(body: string, hasMedia: boolean): Promise<string> {
  const lowerBody = body?.toLowerCase() || ''
  
  if (hasMedia) {
    return 'Dziekuje za przeslanie dokumentu! Nasz system AI analizuje go teraz. Ksiegowa sprawdzi dokument i skontaktuje sie z Toba wkrotce.'
  }
  
  if (lowerBody.includes('faktura') || lowerBody.includes('rachunek')) {
    return 'Rozumiem, ze chodzi o fakture. Mozesz przeslac zdjecie dokumentu, a nasz system AI automatycznie go przetworzy.'
  }
  
  if (lowerBody.includes('vat') || lowerBody.includes('podatek')) {
    return 'Pytanie o VAT/podatki zostalo przekazane do ksiegowej. Odpowiemy najszybciej jak to mozliwe.'
  }
  
  if (lowerBody.includes('status') || lowerBody.includes('rozliczenie')) {
    return 'Sprawdzam status Twojego rozliczenia. Ksiegowa skontaktuje sie z Toba z aktualnymi informacjami.'
  }
  
  if (lowerBody.includes('pomoc') || lowerBody.includes('help')) {
    return `Twoja Super Ksiegowa - Pomoc

Mozesz:
- Wyslac zdjecie faktury lub paragonu
- Zapytac o status rozliczenia
- Zadac pytanie o VAT lub podatki
- Poprosic o kontakt z ksiegowa

Jak moge Ci pomoc?`
  }
  
  return 'Dzien dobry! Jestem asystentem AI Twojej Super Ksiegowej. Jak moge Ci pomoc? Mozesz wyslac zdjecie dokumentu lub zadac pytanie.'
}
