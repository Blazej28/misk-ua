import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { MAX_MEDIA_BYTES, mediaProxyPathToUrl } from '@/lib/whatsapp/twilio-security'

/**
 * GET /api/media/2010-04-01/Accounts/AC…/Messages/MM…/Media/ME…
 * Pośrednik do załączników WhatsApp w Twilio.
 *
 * Wcześniej przekazywał DOWOLNĄ ścieżkę do api.twilio.com z kluczem konta (bez logowania),
 * czyli udostępniał całe API Twilio. Teraz:
 * - tylko ścieżka pliku multimediów naszego konta,
 * - tylko gdy plik należy do wiadomości firmy, do której użytkownik ma dostęp,
 * - bez cache publicznego.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  const twilioUrl = mediaProxyPathToUrl(path ?? [])
  if (!twilioUrl) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })

  const u = await requireUser()
  if (u.error) return u.error

  const supabase = createServiceRoleClient()
  const { data: rows } = await supabase
    .from('whatsapp_messages')
    .select('company_id')
    .or(`original_twilio_media_url.eq."${twilioUrl}",media_url.eq."${twilioUrl}"`)
    .limit(1)
  const msg = rows?.[0]
  if (!msg) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
  if (u.user.role !== 'super_admin') {
    if (!msg.company_id) return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
    const g = await requireCompanyAccess(msg.company_id)
    if (g.error) return g.error
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  if (!accountSid || !authToken) {
    return NextResponse.json({ error: 'Media service not configured' }, { status: 500 })
  }

  try {
    const response = await fetch(twilioUrl, {
      headers: { Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}` },
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) {
      return NextResponse.json({ error: 'Nie udało się pobrać pliku' }, { status: response.status === 404 ? 404 : 502 })
    }
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength > MAX_MEDIA_BYTES) return NextResponse.json({ error: 'Plik za duży' }, { status: 413 })
    const contentType = response.headers.get('content-type') || 'application/octet-stream'
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': contentType.startsWith('image/') || contentType === 'application/pdf' ? 'inline' : 'attachment',
      },
    })
  } catch (error) {
    console.error('[media] proxy error:', (error as Error).message)
    return NextResponse.json({ error: 'Błąd serwera' }, { status: 500 })
  }
}
