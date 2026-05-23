import { NextRequest, NextResponse } from 'next/server'

// Proxy endpoint to fetch Twilio media with authentication
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path } = await params
    
    // Reconstruct the Twilio media URL from path segments
    // Expected format: /api/media/Accounts/XXXX/Messages/XXXX/Media/XXXX
    const mediaPath = path.join('/')
    const twilioUrl = `https://api.twilio.com/${mediaPath}`
    
    // Get Twilio credentials from environment
    const accountSid = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN
    
    if (!accountSid || !authToken) {
      console.error('[v0] Missing Twilio credentials for media proxy')
      return NextResponse.json(
        { error: 'Media service not configured' },
        { status: 500 }
      )
    }
    
    // Create Basic Auth header
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
    
    // Fetch from Twilio with authentication
    const response = await fetch(twilioUrl, {
      headers: {
        'Authorization': `Basic ${auth}`,
      },
    })
    
    if (!response.ok) {
      console.error('[v0] Twilio media fetch failed:', response.status, response.statusText)
      return NextResponse.json(
        { error: 'Failed to fetch media' },
        { status: response.status }
      )
    }
    
    // Get the content type and body
    const contentType = response.headers.get('content-type') || 'application/octet-stream'
    const buffer = await response.arrayBuffer()
    
    // Return the media with appropriate headers
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400', // Cache for 24 hours
      },
    })
  } catch (error) {
    console.error('[v0] Media proxy error:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}
