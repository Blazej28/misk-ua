import { NextRequest, NextResponse } from 'next/server'

// Test endpoint - symuluje odpowiedź webhook żeby sprawdzić czy TwiML jest poprawny
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Disabled in production' }, { status: 403 })
  }
  const testMessage = "Testowa odpowiedź z systemu księgowego. ZUS do zapłaty: 4255,44 zł"
  
  const escapedResponse = testMessage
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
  
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${escapedResponse}</Message>
</Response>`

  return new NextResponse(twiml, {
    headers: { 
      'Content-Type': 'text/xml',
      'Cache-Control': 'no-store'
    }
  })
}

// Test POST - symuluje dokładnie to co robi webhook
export async function POST(request: NextRequest) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Disabled in production' }, { status: 403 })
  }
  try {
    const formData = await request.formData()
    const body = formData.get('Body') as string || 'brak treści'
    const from = formData.get('From') as string || 'brak numeru'
    
    const responseMessage = `Otrzymałem: "${body}" od ${from}. System działa poprawnie.`
    
    const escapedResponse = responseMessage
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
    
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${escapedResponse}</Message>
</Response>`

    return new NextResponse(twiml, {
      headers: { 
        'Content-Type': 'text/xml',
        'Cache-Control': 'no-store'
      }
    })
  } catch (error) {
    const errorTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>Błąd testu: ${error instanceof Error ? error.message : 'nieznany'}</Message>
</Response>`
    return new NextResponse(errorTwiml, {
      headers: { 'Content-Type': 'text/xml' }
    })
  }
}
