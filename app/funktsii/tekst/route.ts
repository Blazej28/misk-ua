import { FEATURES } from '@/lib/marketing/features'
import { featuresText, parseAudience } from '@/lib/marketing/features-text'
import { FEATURES_PATHS, featuresPath } from '@/lib/marketing/features-types'

/**
 * Lista funkcji jako zwykły tekst (Markdown) – do wklejenia w ChatGPT albo wysłania mailem.
 * /funktsii/tekst?dlia=bukhhalteriv | firm (bez parametru: wszystko; stare ?dla=ksiegowa|klient też). Publiczna, bez logowania.
 */
export function GET(request: Request) {
  const url = new URL(request.url)
  const audience = parseAudience(url.searchParams.get(FEATURES_PATHS.param) ?? url.searchParams.get('dla'))
  const body = featuresText(FEATURES, audience, `${url.origin}${featuresPath(audience)}`)
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  })
}
