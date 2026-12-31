import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { elevenLabsConfig, elevenLabsVoiceName } from '@/lib/si-msk/elevenlabs'
import { NARRATION_CLIPS, narrationClip } from '@/lib/tour/narration-clips'
import { currentClips, recordClip, type RecordResult } from '@/lib/tour/record-clip'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const PROBLEM: Partial<Record<RecordResult, [number, string]>> = {
  busy: [409, 'Ten tekst właśnie się nagrywa albo ostatnia próba była przed chwilą – odczekaj 15 minut'],
  limit: [429, 'Dzienny limit nagrań – spróbuj jutro'],
  speech: [502, 'ElevenLabs nie nagrał tego tekstu'],
  storage: [502, 'Nagranie powstało, ale nie udało się go zapisać'],
  unavailable: [503, 'Nie udało się sprawdzić limitu nagrań – spróbuj za chwilę'],
}

const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status })

/** Lista tekstów samouczków z informacją, które są już nagrane. */
export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  try {
    const cfg = elevenLabsConfig()
    const [{ have: recorded }, voice] = await Promise.all([currentClips(cfg), cfg ? elevenLabsVoiceName(cfg) : null])
    return NextResponse.json({
      success: true,
      configured: !!cfg,
      voice,
      clips: NARRATION_CLIPS.map(c => ({ ...c, recordedAt: recorded.get(c.id) ?? null })),
    })
  } catch (e) {
    console.error('[glos-samouczkow]', e)
    return fail(502, 'Nie udało się odczytać listy nagrań')
  }
}

/** POST {id, again?} → nagrywa JEDEN tekst głosem MiSKi i zapisuje plik (panel woła to po kolei dla brakujących). */
export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const body = (await request.json().catch(() => ({}))) as { id?: unknown; again?: unknown }
  const clip = typeof body.id === 'string' ? narrationClip(body.id) : null
  if (!clip) return fail(400, 'Nie ma takiego tekstu')
  const cfg = elevenLabsConfig()
  if (!cfg) return fail(503, 'Głos MiSKi nie jest ustawiony (ElevenLabs)')
  // „Nagraj jeszcze raz” przy nagranym tekście jest świadome; przy brakującym automat mógł już zdążyć
  const problem = PROBLEM[await recordClip(cfg, clip, body.again === true)]
  if (problem) return fail(...problem)
  return NextResponse.json({ success: true, recordedAt: new Date().toISOString() })
}
