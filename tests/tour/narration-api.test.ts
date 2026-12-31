import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { NARRATION_CLIPS } from '@/lib/tour/narration-clips'
import { ChaosDb } from '../helpers/chaos-supabase'

let db: ChaosDb
const h = vi.hoisted(() => ({
  admin: true,
  saved: new Map<string, ArrayBuffer>(),
  spoken: [] as string[],
  limited: false,
  broken: false,
  storageErrors: 0,
  model: 'm',
}))
vi.mock('@/lib/company-lifecycle', () => ({
  requireSuperAdmin: async () =>
    h.admin ? { user: { id: 'admin' } } : { error: NextResponse.json({ success: false }, { status: 403 }) },
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/si-msk/elevenlabs', () => ({
  elevenLabsConfig: () => ({ key: 'k', voiceId: 'v', model: h.model }),
  elevenLabsVoiceName: async () => 'Wanda',
  elevenLabsSpeech: async (_: unknown, text: string) => {
    h.spoken.push(text)
    if (h.broken) return null
    return { audio: new Uint8Array([1, 2, 3]).buffer, text, requestId: null, historyId: null }
  },
}))
vi.mock('@/lib/tour/narration-store', () => ({
  recordedClips: async () => new Map([...h.saved.keys()].map(id => [id, new Date().toISOString()])),
  saveClip: async (id: string, a: ArrayBuffer) => {
    if (h.storageErrors-- > 0) throw new Error('magazyn')
    h.saved.set(id, a)
  },
  readClip: async (id: string) => h.saved.get(id) ?? null,
}))

import { GET as LIST, POST } from '@/app/api/nimda/glos-samouczkow/route'
import { recordMissingClips } from '@/lib/tour/record-missing'
import { GET as PLAY } from '@/app/api/public/glos-samouczka/[id]/route'

const post = (id: string) =>
  POST(new NextRequest('http://x/api/nimda/glos-samouczkow', { method: 'POST', body: JSON.stringify({ id }) }))
const play = (id: string) => PLAY(new Request('http://x'), { params: Promise.resolve({ id }) })
const clip = NARRATION_CLIPS[0]

describe('nagrania samouczków', () => {
  beforeEach(() => {
    h.admin = true
    h.limited = false
    h.broken = false
    h.storageErrors = 0
    h.model = 'm'
    h.saved.clear()
    h.spoken = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
    db = new ChaosDb()
    // Skrót zasad funkcji z migracji 495 (prawdziwa, także równolegle: tests/db/glos-samouczkow.test.ts)
    db.defineRpc('misk_tutorial_voice_claim', a => {
      const rows = db.rows('tutorial_voice_clips')
      const c = rows.find(r => r.clip_id === a.p_clip)
      if (c?.lease_until) return 'busy'
      if (c?.voice_key === a.p_voice_key && !a.p_force) return 'recorded'
      if (h.limited) return 'limit'
      const claim = { claimed_key: a.p_voice_key, claimed_at: new Date().toISOString(), lease_until: '2099-01-01' }
      if (c) Object.assign(c, claim)
      else rows.push({ clip_id: a.p_clip, voice_key: null, ...claim })
      return 'claimed'
    })
  })

  it('odtworzenie niczego nie generuje: przed nagraniem 404, po nagraniu gotowy plik', async () => {
    expect((await play(clip.id)).status).toBe(404)
    expect(h.spoken).toEqual([])
    expect((await post(clip.id)).status).toBe(200)
    expect(h.spoken).toEqual([clip.text])
    const res = await play(clip.id)
    expect(res.headers.get('content-type')).toBe('audio/mpeg')
    expect((await res.arrayBuffer()).byteLength).toBe(3)
    expect(h.spoken).toHaveLength(1)
    const list = await (await LIST()).json()
    expect(list.clips.filter((c: { recordedAt: string | null }) => c.recordedAt)).toHaveLength(1)
  })

  it('nagrywa tylko superadmin, tylko teksty z listy i do dziennego limitu', async () => {
    expect((await post('0123456789abcdef')).status).toBe(400)
    h.limited = true
    expect((await post(clip.id)).status).toBe(429)
    h.admin = false
    expect((await post(clip.id)).status).toBe(403)
    expect((await LIST()).status).toBe(403)
    expect(h.spoken).toEqual([])
  })

  it('automat nagrywa każdy brakujący tekst dokładnie raz, a potem nic nie wysyła', async () => {
    h.saved.set(clip.id, new ArrayBuffer(1))
    const all = NARRATION_CLIPS.length
    expect(await recordMissingClips(Date.now() + 60_000)).toEqual({ recorded: all - 1, left: 0 })
    expect(new Set(h.spoken).size).toBe(all - 1)
    expect(h.spoken).not.toContain(clip.text)
    expect(await recordMissingClips(Date.now() + 60_000)).toEqual({ recorded: 0, left: 0 })
    expect(h.spoken).toHaveLength(all - 1)
  })

  it('automat staje po błędzie ElevenLabs, po limicie i po czasie', async () => {
    h.broken = true
    expect(await recordMissingClips(Date.now() + 60_000)).toMatchObject({ recorded: 0, error: expect.any(String) })
    expect(h.spoken).toHaveLength(1)
    h.broken = false
    db.rows('tutorial_voice_clips').length = 0
    h.limited = true
    expect(await recordMissingClips(Date.now() + 60_000)).toMatchObject({ recorded: 0, error: expect.any(String) })
    h.limited = false
    expect(await recordMissingClips(Date.now() - 1)).toMatchObject({ recorded: 0 })
    expect(h.spoken).toHaveLength(1)
  })

  it('panel i automat naraz: każdy tekst nagrany i opłacony raz', async () => {
    await Promise.all([
      recordMissingClips(Date.now() + 60_000),
      recordMissingClips(Date.now() + 60_000),
      post(clip.id),
      post(clip.id),
    ])
    expect(h.spoken).toHaveLength(new Set(h.spoken).size)
    expect(new Set(h.spoken).size).toBe(NARRATION_CLIPS.length)
  })

  it('zmiana modelu nagrywa teksty od nowa, a pliki sprzed rejestru są uznane za dobre', async () => {
    for (const c of NARRATION_CLIPS) h.saved.set(c.id, new ArrayBuffer(1))
    expect(await recordMissingClips(Date.now() + 60_000)).toEqual({ recorded: 0, left: 0 })
    h.model = 'nowy'
    expect(await recordMissingClips(Date.now() + 60_000)).toEqual({ recorded: NARRATION_CLIPS.length, left: 0 })
    expect(await recordMissingClips(Date.now() + 60_000)).toEqual({ recorded: 0, left: 0 })
    expect(h.spoken).toHaveLength(NARRATION_CLIPS.length)
  })

  it('baza nie potwierdza limitu → nic nie idzie do ElevenLabs', async () => {
    db.failWhen(o => o.op === 'rpc')
    expect((await post(clip.id)).status).toBe(503)
    expect(h.spoken).toEqual([])
  })

  it('chwilowy błąd magazynu albo rejestru nie kosztuje drugiego nagrania', async () => {
    h.storageErrors = 2
    db.failWhen(o => o.table === 'tutorial_voice_clips' && o.op === 'update')
    expect((await post(clip.id)).status).toBe(200)
    await recordMissingClips(Date.now() + 60_000)
    expect(h.spoken.filter(t => t === clip.text)).toHaveLength(1)
  })
})
