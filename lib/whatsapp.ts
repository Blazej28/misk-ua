// WhatsApp integration helpers for client-side usage
// WhatsAppMessage type is defined in lib/types.ts - import from there
import { normalizePhone } from '@/lib/phone'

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

// Format phone number to international format (numer krajowy bez kierunkowego → kraj tej wersji, lib/phone.ts)
export function formatPhoneNumber(phone: string): string {
  return normalizePhone(phone) ?? `+${phone.replace(/\D/g, '')}`
}
