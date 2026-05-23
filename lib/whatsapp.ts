// WhatsApp integration helpers for client-side usage

export interface WhatsAppMessage {
  id: string
  from: string
  to: string
  body: string
  direction: 'incoming' | 'outgoing'
  status: 'sent' | 'delivered' | 'read' | 'failed'
  mediaUrls?: string[]
  timestamp: Date
}

export interface SendMessageParams {
  to: string
  message: string
  mediaUrl?: string
}

// Send a WhatsApp message via our API
export async function sendWhatsAppMessage(params: SendMessageParams): Promise<{
  success: boolean
  messageSid?: string
  error?: string
}> {
  try {
    const response = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    })
    
    const data = await response.json()
    
    if (!response.ok) {
      return { success: false, error: data.error }
    }
    
    return { success: true, messageSid: data.messageSid }
  } catch (error) {
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Network error' 
    }
  }
}

// Format phone number to international format
export function formatPhoneNumber(phone: string): string {
  // Remove all non-digit characters
  let cleaned = phone.replace(/\D/g, '')
  
  // Add Poland country code if not present
  if (cleaned.startsWith('48')) {
    return `+${cleaned}`
  } else if (cleaned.length === 9) {
    return `+48${cleaned}`
  }
  
  return `+${cleaned}`
}

// Get WhatsApp Sandbox join instructions
export function getSandboxInstructions(sandboxCode: string): string {
  return `Aby połączyć się z WhatsApp Sandbox:

1. Zapisz numer Twilio Sandbox w kontaktach
2. Wyślij wiadomość: "join ${sandboxCode}"
3. Po potwierdzeniu możesz normalnie pisać

Numer Sandbox znajdziesz w panelu Twilio:
https://console.twilio.com/us1/develop/sms/try-it-out/whatsapp-learn`
}
