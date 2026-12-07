import { FEATURES } from '@/lib/marketing/features'
import { featuresText, parseAudience } from '@/lib/marketing/features-text'

/**
 * Lista funkcji jako zwykły tekst (Markdown) – do wklejenia w ChatGPT albo wysłania mailem.
 * /funkcje/tekst?dla=ksiegowa | klient (bez parametru: wszystko). Publiczna, bez logowania.
 */
export function GET(request: Request) {
  const url = new URL(request.url)
  const body = featuresText(FEATURES, parseAudience(url.searchParams.get('dla')), `${url.origin}/funkcje`)
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  })
}
