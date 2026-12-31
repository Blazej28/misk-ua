import { NextResponse } from 'next/server'
import { narrationClip } from '@/lib/tour/narration-clips'
import { readClip } from '@/lib/tour/narration-store'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/glos-samouczka/<numer> → gotowe nagranie MiSKi (mp3) do kroku samouczka.
 * Publiczne (słychać je też na /samouczki bez logowania); oddaje tylko nagrania tekstów z listy NARRATION_CLIPS.
 * Niczego nie generuje: brak nagrania = 404, a samouczek działa wtedy bez głosu.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!narrationClip(id)) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=300' } })
  const audio = await readClip(id).catch(e => {
    console.error('[glos-samouczka]', (e as Error).message)
    return null
  })
  if (!audio) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } })
  return new NextResponse(audio, {
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(audio.byteLength),
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  })
}
