import { NextRequest, NextResponse } from 'next/server'
import twilio from 'twilio'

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
