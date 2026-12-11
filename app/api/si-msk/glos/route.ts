import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/session'
import { jsonError } from '@/lib/auth/company-access'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'

export const dynamic = 'force-dynamic'

/**
 * Etap 8 MiSKi: naturalny głos (OpenAI gpt-4o-mini-tts). Plik identyczny w PL, SK i UA – język z VOICE_LOCALE.
 * GET → {available} (czy jest klucz OPENAI_API_KEY w Vercelu); POST {text} → audio/mpeg.
 * Bez klucza (204) albo przy błędzie okienko MiSKi czyta głosem przeglądarki – nic się nie psuje.
 * Koszt ok. 0,01 zł za krótką odpowiedź; tekst do 1500 znaków, tylko zalogowani.
 */
const MAX = 1500
const INSTRUCTIONS: Record<string, string> = {
  pl: 'Mów po polsku, naturalnie i ciepło, jak życzliwa, kompetentna księgowa. Spokojne, dość żwawe tempo, wyraźne kwoty i daty.',
  sk: 'Hovor po slovensky, prirodzene a srdečne, ako milá a kompetentná účtovníčka. Pokojné, svižné tempo, zreteľné sumy a dátumy.',
  uk: 'Говори українською, природно й тепло, як доброзичлива, компетентна бухгалтерка. Спокійний, жвавий темп, чіткі суми й дати.',
}

const key = () => process.env.OPENAI_API_KEY?.trim() || ''

export async function GET() {
  return NextResponse.json({ available: !!key() })
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return jsonError(401, 'Zaloguj się')
  if (!key()) return new NextResponse(null, { status: 204 })
  const body = (await request.json().catch(() => ({}))) as { text?: unknown }
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX) : ''
  if (!text) return jsonError(400, 'Brak tekstu')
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
