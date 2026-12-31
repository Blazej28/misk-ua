// WhatsApp integration helpers for client-side usage
// WhatsAppMessage type is defined in lib/types.ts - import from there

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
      body: JSON.stringify(params),
    })

    const data = await response.json()

    if (!response.ok) {
      return { success: false, error: data.error }
    }

    return { success: true, messageSid: data.messageSid }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network error',
    }
  }
}

// Format phone number to international format
export function formatPhoneNumber(phone: string): string {
  // Remove all non-digit characters
  let cleaned = phone.replace(/\D/g, '')

  // Numer krajowy bez kierunkowego: 9 cyfr albo 10 cyfr z 0 na początku
  if (cleaned.length === 9) return `+380${cleaned}`
  if (cleaned.length === 10 && cleaned.startsWith('0')) return `+38${cleaned}`

  return `+${cleaned}`
}
