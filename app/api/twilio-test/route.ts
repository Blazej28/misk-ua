import { NextRequest, NextResponse } from 'next/server'

// GET /api/twilio-test - testuje połączenie z Twilio
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Disabled in production' }, { status: 403 })
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN

  // Show partial values for debugging (don't expose full credentials)
  const sidPreview = accountSid ? `${accountSid.substring(0, 8)}...${accountSid.substring(accountSid.length - 4)}` : 'NOT SET'
  const tokenPreview = authToken ? `${authToken.substring(0, 4)}...${authToken.substring(authToken.length - 4)} (len: ${authToken.length})` : 'NOT SET'

  console.log('[v0] Twilio Test - Account SID:', sidPreview)
  console.log('[v0] Twilio Test - Auth Token:', tokenPreview)

  if (!accountSid || !authToken) {
    return NextResponse.json({
      error: 'Missing credentials',
      accountSid: sidPreview,
      authToken: tokenPreview
    }, { status: 400 })
  }

  // Test API call to Twilio - just check if credentials work
  try {
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
    
    // Call Twilio Account API to verify credentials
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}.json`, {
      headers: {
        'Authorization': `Basic ${auth}`,
      },
    })

    console.log('[v0] Twilio Test - API response status:', response.status)

    if (response.ok) {
      const data = await response.json()
      return NextResponse.json({
        success: true,
        message: 'Twilio credentials are valid!',
        accountSid: sidPreview,
        accountName: data.friendly_name,
        accountStatus: data.status,
      })
    } else {
      const errorText = await response.text()
      console.error('[v0] Twilio Test - Error:', errorText)
      return NextResponse.json({
        success: false,
        message: 'Twilio returned error',
        status: response.status,
        accountSid: sidPreview,
        authToken: tokenPreview,
        error: errorText.substring(0, 500),
      }, { status: 401 })
    }
  } catch (err) {
    console.error('[v0] Twilio Test - Exception:', err)
    return NextResponse.json({
      success: false,
      error: String(err),
      accountSid: sidPreview,
      authToken: tokenPreview,
    }, { status: 500 })
  }
}
