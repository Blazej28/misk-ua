import { generateText } from '@/lib/ai/private'

/**
 * Wiadomości głosowe z WhatsAppa: Meta przysyła nagranie jako załącznik „audio” (zwykle OGG/Opus),
 * pobieramy je przez Graph API i zamieniamy na tekst modelem z wejściem audio (Vercel AI Gateway,
 * te same zasady prywatności co reszta AI). Tekst idzie dalej jak zwykła wiadomość – do MiSKI.
 */

/** Model do transkrypcji (musi przyjmować pliki audio); WA_TRANSCRIBE_MODEL nadpisuje. */
export const TRANSCRIBE_MODEL = process.env.WA_TRANSCRIBE_MODEL || 'google/gemini-2.5-flash'

/** Najdłuższe nagranie, które przepisujemy (ok. 10 minut głosówki WhatsApp). */
export const MAX_VOICE_BYTES = 8 * 1024 * 1024

export const VOICE_FAILED_TEXT = 'Nie udało się odsłuchać wiadomości głosowej. Spróbuj nagrać ją jeszcze raz albo napisz tekstem.'

/** Czy załącznik to nagranie głosowe (a nie np. plik muzyczny wysłany jako dokument – ten też przepisujemy). */
export function isVoiceMedia(mimeType: string | null | undefined, metaType?: string): boolean {
  return metaType === 'audio' || /^audio\//i.test(mimeType ?? '')
}

/** Czyści odpowiedź modelu: bez cudzysłowów, prefiksów „Transkrypcja:” i pustych znaczników. */
export function cleanTranscript(raw: string): string {
  let t = String(raw ?? '').trim()
  t = t.replace(/^(transkrypcja|transcript(ion)?)\s*:\s*/i, '')
  t = t.replace(/^["„“”']+|["„“”']+$/g, '').trim()
  if (/^\[?(cisza|brak mowy|niezrozumiałe|no speech)\]?\.?$/i.test(t)) return ''
  return t.slice(0, 4000)
}

export interface VoiceUsage {
  model: string
  bytes: number
  input_tokens: number | null
  output_tokens: number | null
}

/**
 * Zamienia nagranie na tekst. text = null, gdy się nie udało albo nagranie jest bez mowy.
 * usage (tokeny modelu) zapisujemy przy wiadomości – do statystyk kosztu głosówek.
 */
export async function transcribeVoice(buffer: ArrayBuffer, mimeType: string): Promise<{ text: string | null; usage: VoiceUsage }> {
  const usage: VoiceUsage = { model: TRANSCRIBE_MODEL, bytes: buffer.byteLength, input_tokens: null, output_tokens: null }
  if (!buffer.byteLength || buffer.byteLength > MAX_VOICE_BYTES) return { text: null, usage }
  try {
    const result = await generateText({
      model: TRANSCRIBE_MODEL,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text:
                'Przepisz dokładnie tę wiadomość głosową (zwykle po polsku). Zwróć wyłącznie przepisany tekst, z interpunkcją, bez komentarzy i bez tłumaczenia. Liczby, kwoty, daty i NIP zapisuj cyframi. Jeśli w nagraniu nie ma mowy, zwróć [cisza].',
            },
            { type: 'file', data: new Uint8Array(buffer), mediaType: mimeType.split(';')[0].trim() || 'audio/ogg' },
          ],
        },
      ],
      maxOutputTokens: 2000,
      abortSignal: AbortSignal.timeout(45_000),
    })
    usage.input_tokens = result.totalUsage?.inputTokens ?? null
    usage.output_tokens = result.totalUsage?.outputTokens ?? null
    return { text: cleanTranscript(result.text) || null, usage }
  } catch (e) {
    console.error('[whatsapp/voice] transkrypcja:', (e as Error).message?.slice(0, 200))
    return { text: null, usage }
  }
}

/** Statystyki głosówek z wpisów whatsapp_messages.raw_payload (voice, voice_usage). */
export function voiceStats(payloads: ({ voice?: boolean; transcribed?: boolean; voice_usage?: VoiceUsage[] } | null)[]) {
  const voice = payloads.filter(p => p?.voice)
  const usage = voice.flatMap(p => p?.voice_usage ?? [])
  return {
    voice_messages: voice.length,
    voice_failed: voice.filter(p => p?.transcribed === false).length,
    voice_input_tokens: usage.reduce((n, u) => n + (u.input_tokens ?? 0), 0),
    voice_output_tokens: usage.reduce((n, u) => n + (u.output_tokens ?? 0), 0),
    voice_mb: Math.round((usage.reduce((n, u) => n + u.bytes, 0) / 1048576) * 10) / 10,
  }
}
