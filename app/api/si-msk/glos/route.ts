import { apiError } from '@/lib/http/api-errors'
import { after, NextRequest, NextResponse } from 'next/server'
import { getSession, getSessionUser } from '@/lib/session'
import { jsonError } from '@/lib/auth/company-access'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'
import { deleteElevenLabsHistory, elevenLabsConfig, elevenLabsSpeech } from '@/lib/si-msk/elevenlabs'

export const dynamic = 'force-dynamic'
// po odpowiedzi jeszcze usuwamy odczyt z historii ElevenLabs (kilka prób w ok. 40 s)
export const maxDuration = 120

/**
 * Naturalny głos MiSKi: ElevenLabs (lib/si-msk/elevenlabs.ts), a gdy nie jest ustawiony albo nie odpowiada –
 * OpenAI gpt-4o-mini-tts. Język z VOICE_LOCALE.
 * GET → {available} (czy w Vercelu jest ustawiony któryś głos); POST {text} → audio/mpeg.
 * Bez kluczy (204) albo przy błędzie okienko MiSKi czyta głosem przeglądarki – nic się nie psuje.
 * Koszt krótkiej odpowiedzi (ok. 300 znaków): OpenAI ok. 0,01 zł, ElevenLabs ok. 0,05 zł; tekst do 1500 znaków, tylko zalogowani.
 * Limit na osobę (przegląd architektury F-07): TTS_PER_10_MIN w 10 min i TTS_PER_DAY na dobę; po przekroczeniu
 * 429 – okienko MiSKi czyta wtedy głosem przeglądarki.
 */
const MAX = 1500
const INSTRUCTIONS: Record<string, string> = {
  pl: 'Mów po polsku, naturalnie i ciepło, jak życzliwa, kompetentna księgowa. Spokojne, dość żwawe tempo, wyraźne kwoty i daty.',
  sk: 'Hovor po slovensky, prirodzene a srdečne, ako milá a kompetentná účtovníčka. Pokojné, svižné tempo, zreteľné sumy a dátumy.',
  uk: 'Говори українською, природно й тепло, як доброзичлива, компетентна бухгалтерка. Спокійний, жвавий темп, чіткі суми й дати.',
}

const TTS_PER_10_MIN = 40
const TTS_PER_DAY = 300
/** Demo jest otwarte bez rejestracji, a płaci za nie nasze konto ElevenLabs: limit na dobę na jedno demo i na wszystkie razem. */
const DEMO_PER_DAY = 15
const DEMO_ALL_PER_DAY = 60

const key = () => process.env.OPENAI_API_KEY?.trim() || ''

export async function GET() {
  return NextResponse.json({ available: !!key() || !!elevenLabsConfig() })
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return apiError(401, 'login')
  let eleven = elevenLabsConfig()
  if (!eleven && !key()) return new NextResponse(null, { status: 204 })
  const body = (await request.json().catch(() => ({}))) as { text?: unknown }
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX) : ''
  if (!text) return jsonError(400, 'Brak tekstu')
  if (
    (await keyRateLimited('miska-tts-10m', user.id, TTS_PER_10_MIN, 10 * 60_000)) ||
    (await keyRateLimited('miska-tts-day', user.id, TTS_PER_DAY, 24 * 60 * 60_000))
  ) {
    return jsonError(429, 'Limit odczytów głosem na dziś – MiSKa przeczyta odpowiedź głosem przeglądarki')
  }
  if (eleven && (await getSession())?.demo) {
    const used =
      (await keyRateLimited('miska-tts-demo', user.id, DEMO_PER_DAY, 24 * 60 * 60_000)) ||
      (await keyRateLimited('miska-tts-demo-all', 'demo', DEMO_ALL_PER_DAY, 24 * 60 * 60_000))
    if (used) eleven = null
    if (!eleven && !key()) return new NextResponse(null, { status: 204 })
  }
  console.info('[miska-tts] znaki:', text.length)
  if (eleven) {
    const speech = await elevenLabsSpeech(eleven, text)
    if (speech) {
      const { audio, ...entry } = speech
      const cfg = eleven
      after(() => deleteElevenLabsHistory(cfg, entry))
      return new NextResponse(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } })
    }
    if (!key()) return jsonError(502, 'Głos niedostępny')
  }
  try {
    const r = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.MISKA_TTS_MODEL?.trim() || 'gpt-4o-mini-tts',
        voice: process.env.MISKA_TTS_VOICE?.trim() || 'coral',
        input: text,
        instructions: INSTRUCTIONS[VOICE_LOCALE.lang] ?? INSTRUCTIONS.pl,
        response_format: 'mp3',
      }),
      signal: AbortSignal.timeout(20000),
    })
    if (!r.ok || !r.body) {
      console.error('[miska-tts]', r.status, (await r.text().catch(() => '')).slice(0, 300))
      return jsonError(502, 'Głos niedostępny')
    }
    return new NextResponse(r.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[miska-tts]', e)
    return jsonError(502, 'Głos niedostępny')
  }
}
