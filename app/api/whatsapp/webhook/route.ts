import { NextRequest, NextResponse, after } from 'next/server'
import { sendWhatsAppText } from '@/lib/whatsapp/send'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { handleIncomingWhatsApp, storeIncomingMedia, type IncomingMedia } from '@/lib/whatsapp/incoming'
import {
  MAX_MEDIA_BYTES,
  isAllowedTwilioMediaUrl,
  isValidTwilioSignature,
  webhookUrlCandidates,
} from '@/lib/whatsapp/twilio-security'

// Odczyt dokumentu przez AI i MiSKA działają po odpowiedzi (after) – potrzebują więcej czasu
export const maxDuration = 120

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'

// Twilio webhook - receives incoming WhatsApp messages
export async function POST(request: NextRequest) {
  const startTime = Date.now()
  const supabase = createServiceRoleClient()

  try {
    const formData = await request.formData()

    // 1. Autentyczność: tylko żądania podpisane przez Twilio (X-Twilio-Signature)
    const params: Record<string, string> = {}
    formData.forEach((value, key) => {
      if (typeof value === 'string') params[key] = value
    })
    const skipSignature = process.env.NODE_ENV !== 'production' && process.env.TWILIO_SKIP_SIGNATURE === 'true'
    if (
      !skipSignature &&
      !isValidTwilioSignature(
        request.headers.get('x-twilio-signature'),
        webhookUrlCandidates(request.url, request.headers),
        params,
      )
    ) {
      console.warn('[whatsapp/webhook] odrzucono żądanie bez ważnego podpisu Twilio')
      return new NextResponse('Forbidden', { status: 403 })
    }

    // 2. Idempotencja: Twilio ponawia webhook przy timeoucie – tej samej wiadomości nie przetwarzamy drugi raz
    const incomingSid = params.MessageSid
    if (incomingSid) {
      const { data: dup } = await supabase
        .from('whatsapp_messages')
        .select('id')
        .eq('message_sid', incomingSid)
        .eq('direction', 'incoming')
        .limit(1)
      if (dup && dup.length > 0) {
        return new NextResponse(EMPTY_TWIML, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })
      }
    }

    const from = params.From || '' // np. "whatsapp:+48731282923"
    const to = params.To || process.env.TWILIO_WHATSAPP_NUMBER || 'whatsapp:+14155238886'
    const body = params.Body || ''
    const messageSid = params.MessageSid || ''
    const accountSid = params.AccountSid || null
    const numMedia = parseInt(params.NumMedia || '0')

    // Załączniki (zdjęcia, PDF) – pobieramy z Twilio do prywatnego magazynu
    const mediaFiles: IncomingMedia[] = []
    const accountSidEnv = process.env.TWILIO_ACCOUNT_SID
    const authToken = process.env.TWILIO_AUTH_TOKEN
    for (let i = 0; i < Math.min(numMedia, 10); i++) {
      const twilioMediaUrl = params[`MediaUrl${i}`]
      const mediaContentType = params[`MediaContentType${i}`]
      if (!twilioMediaUrl) continue
      // Klucz Twilio wysyłamy wyłącznie do api.twilio.com naszego konta
      if (!isAllowedTwilioMediaUrl(twilioMediaUrl)) {
        console.warn('[whatsapp/webhook] pominięto załącznik spoza Twilio')
        continue
      }
      const item: IncomingMedia = {
        originalUrl: twilioMediaUrl,
        storedUrl: twilioMediaUrl,
        contentType: mediaContentType || 'application/octet-stream',
        fileName: `document-${i}`,
        bytes: null,
      }
      if (accountSidEnv && authToken) {
        try {
          const auth = Buffer.from(`${accountSidEnv}:${authToken}`).toString('base64')
          const res = await fetch(twilioMediaUrl, {
            headers: { Authorization: `Basic ${auth}` },
            signal: AbortSignal.timeout(15000),
          })
          const declaredSize = Number(res.headers.get('content-length') || 0)
          if (res.ok && declaredSize <= MAX_MEDIA_BYTES) {
            const stored = await storeIncomingMedia({
              buffer: await res.arrayBuffer(),
              contentType: mediaContentType,
              messageSid,
              index: i,
            })
            Object.assign(item, stored)
          }
        } catch (downloadError) {
          console.error(`[whatsapp/webhook] załącznik ${i}: błąd pobierania`, downloadError)
        }
      }
      mediaFiles.push(item)
    }

    const result = await handleIncomingWhatsApp({
      from,
      to,
      body,
      messageSid,
      accountSid,
      mediaFiles,
      numMedia,
      rawPayload: params,
      startTime,
    })

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${sanitizeForTwilio(result.reply)}</Message>
</Response>`

    // Dłuższa praca (odczyt dokumentu, MiSKA) po odpowiedzi – wynik idzie osobną wiadomością
    if (result.background) {
      const job = result.background
      const comp = result.company
      after(async () => {
        try {
          const text = await job()
          if (text) await sendWhatsAppText({ to: from, body: text, companyId: comp?.id ?? null, companyName: comp?.name ?? null, userName: result.userName })
        } catch (e) {
          console.error('[whatsapp/webhook] praca w tle:', (e as Error).message)
          await sendWhatsAppText({ to: from, body: 'Przepraszam, nie udało się dokończyć. Spróbuj ponownie albo napisz „pomoc”.', companyId: comp?.id ?? null })
        }
      })
    }

    return new NextResponse(twiml, {
      headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
  } catch (error) {
    console.error('[whatsapp/webhook] błąd:', error)
    const errorTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>Przepraszam, wystapil blad. Sprobuj ponownie za chwile.</Message>
</Response>`
    return new NextResponse(errorTwiml, {
      headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-cache' },
    })
  }
}

export async function GET() {
  return NextResponse.json({ status: 'WhatsApp webhook active' })
}

/**
 * Sanitize response for Twilio (remove Polish diacritics, escape XML)
 */
function sanitizeForTwilio(text: string): string {
  return text
    .replace(/ą/g, 'a').replace(/Ą/g, 'A')
    .replace(/ć/g, 'c').replace(/Ć/g, 'C')
    .replace(/ę/g, 'e').replace(/Ę/g, 'E')
    .replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .replace(/ń/g, 'n').replace(/Ń/g, 'N')
    .replace(/ó/g, 'o').replace(/Ó/g, 'O')
    .replace(/ś/g, 's').replace(/Ś/g, 'S')
    .replace(/ź/g, 'z').replace(/Ź/g, 'Z')
    .replace(/ż/g, 'z').replace(/Ż/g, 'Z')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
