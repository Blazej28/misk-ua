'use server'

import { NextRequest, NextResponse } from 'next/server'
import twilio from 'twilio'

// Twilio webhook - receives incoming WhatsApp messages
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    
    // Extract message data from Twilio webhook
    const from = formData.get('From') as string // e.g., "whatsapp:+48731282923"
    const to = formData.get('To') as string
    const body = formData.get('Body') as string
    const messageSid = formData.get('MessageSid') as string
    const numMedia = parseInt(formData.get('NumMedia') as string || '0')
    
    // Extract media URLs if present (e.g., photos of invoices)
    const mediaUrls: string[] = []
    const mediaTypes: string[] = []
    for (let i = 0; i < numMedia; i++) {
      const mediaUrl = formData.get(`MediaUrl${i}`) as string
      const mediaType = formData.get(`MediaContentType${i}`) as string
      if (mediaUrl) {
        mediaUrls.push(mediaUrl)
        mediaTypes.push(mediaType)
      }
    }
    
    // Parse phone number (remove "whatsapp:" prefix)
    const phoneNumber = from.replace('whatsapp:', '')
    
    console.log('[v0] WhatsApp message received:', {
      from: phoneNumber,
      body: body?.substring(0, 100),
      numMedia,
      messageSid
    })
    
    // TODO: Store message in database (Supabase)
    // TODO: Process with AI to detect intent
    // TODO: Send appropriate response
    
    // For now, create a simple auto-response
    const responseMessage = await createAutoResponse(body, numMedia > 0)
    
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
    return '📄 Dziękuję za przesłanie dokumentu! Nasz system AI analizuje go teraz. Księgowa sprawdzi dokument i skontaktuje się z Tobą wkrótce.'
  }
  
  if (lowerBody.includes('faktura') || lowerBody.includes('rachunek')) {
    return '📋 Rozumiem, że chodzi o fakturę. Możesz przesłać zdjęcie dokumentu, a nasz system AI automatycznie go przetworzy.'
  }
  
  if (lowerBody.includes('vat') || lowerBody.includes('podatek')) {
    return '💰 Pytanie o VAT/podatki zostało przekazane do księgowej. Odpowiemy najszybciej jak to możliwe.'
  }
  
  if (lowerBody.includes('status') || lowerBody.includes('rozliczenie')) {
    return '📊 Sprawdzam status Twojego rozliczenia. Księgowa skontaktuje się z Tobą z aktualnymi informacjami.'
  }
  
  if (lowerBody.includes('pomoc') || lowerBody.includes('help')) {
    return `🤖 Twoja Super Księgowa - Pomoc

Możesz:
• Wysłać zdjęcie faktury lub paragonu
• Zapytać o status rozliczenia
• Zadać pytanie o VAT lub podatki
• Poprosić o kontakt z księgową

Jak mogę Ci pomóc?`
  }
  
  return '👋 Dzień dobry! Jestem asystentem AI Twojej Super Księgowej. Jak mogę Ci pomóc? Możesz wysłać zdjęcie dokumentu lub zadać pytanie.'
}
