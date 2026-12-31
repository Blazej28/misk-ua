import { NextRequest, NextResponse } from 'next/server'
import { normalizeCode } from '@/lib/referral-program/core'
import { formatMiskNumber, miskWaDigits, waReferralHref } from '@/lib/whatsapp/guest-core'
import { OG_IMAGE_ORIGIN } from '@/lib/marketing/og-image'

/**
 * Krótki link polecający na WhatsApp: /wa/KOD otwiera WhatsApp MiSKi z gotową wiadomością „Dzień dobry MiSKa! 👋 #KOD”.
 * MiSKa czyta kod z wiadomości i podaje link rejestracji przypisany do polecającego (lib/whatsapp/guest.ts).
 * Zamiast przekierowania HTTP zwracamy małą stronę z podglądem linku (ikona MiSK, tytuł) i natychmiastowym
 * przejściem do WhatsAppa – inaczej WhatsApp/Messenger pokazują w podglądzie logo WhatsAppa z wa.me.
 * Bez numeru MiSKi albo z błędnym kodem – zwykła ścieżka polecenia /p/KOD (rejestracja na stronie).
 */
export function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return params.then(({ code }) => {
    const c = normalizeCode(code)
    const digits = miskWaDigits()
    if (!c || !digits) return NextResponse.redirect(new URL(c ? `/p/${c}` : '/register', request.url))
    return new NextResponse(
      waLinkPage(waReferralHref(digits, c), `${request.nextUrl.origin}/wa/${c}`, formatMiskNumber(digits)),
      {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
      },
    )
  })
}

const esc = (s: string) => s.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`)

/** Strona z podglądem linku (Open Graph) i przejściem do WhatsAppa MiSKi. */
function waLinkPage(target: string, selfUrl: string, phone: string): string {
  const title = 'MiSKa – Twoja Super Księgowa na WhatsAppie'
  const desc = `Napisz do MiSKi na WhatsAppie (${phone}): wszystko wytłumaczy i poprowadzi przez rejestrację w MiSK.`
  const icon = `${OG_IMAGE_ORIGIN}/icons/misk-a-512.png`
  const t = esc(target)
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="MiSK – Moja Interaktywna Super Księgowa">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(selfUrl)}">
<meta property="og:image" content="${icon}">
<meta property="og:image:width" content="512">
<meta property="og:image:height" content="512">
<meta property="og:image:alt" content="MiSK">
<meta name="twitter:card" content="summary">
<link rel="icon" href="${OG_IMAGE_ORIGIN}/icons/misk-a-192.png">
<meta http-equiv="refresh" content="0;url=${t}">
</head><body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 16px">
<img src="${icon}" alt="MiSK" width="96" height="96" style="border-radius:20px">
<p>Otwieram WhatsApp z MiSKą…</p>
<p>Numer MiSKi na WhatsAppie: <strong>${esc(phone)}</strong></p>
<p><a href="${t}" style="color:#047857;font-weight:600">Kliknij tutaj, jeśli WhatsApp nie otworzył się sam</a></p>
<script>location.replace(${JSON.stringify(target)})</script>
</body></html>`
}
