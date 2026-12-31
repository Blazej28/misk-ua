'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Circle, Loader2, Mic, Play, RotateCcw, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { APP_LOCALE } from '@/lib/country'

interface Clip {
  id: string
  text: string
  where: string
  kind: 'program' | 'pokazy'
  recordedAt: string | null
}

const KINDS = { program: 'Samouczki w programie', pokazy: 'Pokazy na stronie /samouczki' } as const

/** Superadmin: jednorazowe nagranie tekstów samouczków głosem MiSKi (potem wszyscy słyszą gotowe pliki). */
export default function TutorialVoicePage() {
  const [clips, setClips] = useState<Clip[] | null>(null)
  const [configured, setConfigured] = useState(true)
  const [voice, setVoice] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [job, setJob] = useState<{ done: number; total: number } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const stop = useRef(false)
  const player = useRef<HTMLAudioElement>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const d = await (await fetch('/api/nimda/glos-samouczkow', { cache: 'no-store' })).json()
      if (!d.success) throw new Error(d.error)
      setClips(d.clips)
      setConfigured(d.configured)
      setVoice(d.voice ?? null)
    } catch (e) {
      setError((e instanceof Error && e.message) || 'Nie udało się wczytać listy')
    }
  }, [])
  useEffect(() => {
    void load()
    return () => {
      stop.current = true
    }
  }, [load])

  const record = async (id: string, again = false) => {
    setBusyId(id)
    try {
      const res = await fetch('/api/nimda/glos-samouczkow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, again }),
      })
      const d = await res.json()
      if (!d.success) throw new Error(d.error || 'Nagranie się nie udało')
      setClips(list => list?.map(c => (c.id === id ? { ...c, recordedAt: d.recordedAt } : c)) ?? null)
    } finally {
      setBusyId(null)
    }
  }

  const recordAll = async (todo: Clip[]) => {
    stop.current = false
    setJob({ done: 0, total: todo.length })
    let ok = 0
    let failedInRow = 0
    for (const [i, c] of todo.entries()) {
      if (stop.current) break
      try {
        await record(c.id)
        ok++
        failedInRow = 0
      } catch (e) {
        // Dwa błędy z rzędu = problem z kontem albo limitem, nie z jednym tekstem
        if (++failedInRow >= 2) {
          toast.error(e instanceof Error ? e.message : 'Nagranie się nie udało')
          break
        }
      }
      setJob({ done: i + 1, total: todo.length })
    }
    setJob(null)
    if (ok) toast.success(`Nagrano: ${ok} z ${todo.length}`)
  }

  const listen = (c: Clip) => {
    if (!player.current) return
    player.current.src = `/api/public/glos-samouczka/${c.id}?v=${encodeURIComponent(c.recordedAt ?? '')}`
    player.current.play().catch(() => toast.error('Nie udało się odtworzyć nagrania'))
  }

  const missing = clips?.filter(c => !c.recordedAt) ?? []
  const chars = missing.reduce((n, c) => n + c.text.length, 0)
  const working = !!job || !!busyId

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <Link href="/nimda" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" /> Panel superadmina
      </Link>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Mic className="h-6 w-6 text-primary" /> Głos MiSKi w samouczkach
        </h1>
        <p className="text-sm text-muted-foreground">
          Każdy tekst nagrywa się sam, jeden raz, a potem wszyscy słyszą gotowe nagranie. Nowe i zmienione teksty
          dogrywają się co 10 minut.
        </p>
      </div>
      <audio ref={player} className="hidden" />

      {error && (
        <Card>
          <CardContent className="flex items-center justify-between gap-3 p-4 text-sm">
            {error}
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Spróbuj ponownie
            </Button>
          </CardContent>
        </Card>
      )}
      {!clips && !error && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}

      {clips && (
        <>
          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="font-medium">
                Nagrane: {clips.length - missing.length} z {clips.length}
              </p>
              {voice && <p className="text-sm text-muted-foreground">Głos z ElevenLabs: {voice}</p>}
              {!configured && <p className="text-sm text-destructive">Głos ElevenLabs nie jest ustawiony w Vercelu.</p>}
              {missing.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  Do nagrania zostało {chars.toLocaleString(APP_LOCALE)} znaków. Nagrają się same; jeśli wolisz od razu,
                  kliknij „Nagraj brakujące” i zostaw tę stronę otwartą do końca.
                </p>
              )}
              {job && (
                <progress className="h-2 w-full accent-primary" value={job.done} max={job.total}>
                  {job.done} z {job.total}
                </progress>
              )}
              <div className="flex flex-wrap gap-2">
                {job ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      stop.current = true
                    }}
                  >
                    <Square className="mr-1 h-4 w-4" /> Zatrzymaj ({job.done} z {job.total})
                  </Button>
                ) : (
                  missing.length > 0 && (
                    <Button disabled={!configured || working} onClick={() => void recordAll(missing)}>
                      <Mic className="mr-1 h-4 w-4" /> Nagraj brakujące ({missing.length})
                    </Button>
                  )
                )}
              </div>
            </CardContent>
          </Card>

          {(Object.keys(KINDS) as Clip['kind'][]).map(kind => (
            <section key={kind} className="space-y-2">
              <h2 className="text-sm font-semibold text-muted-foreground">{KINDS[kind]}</h2>
              <ul className="divide-y rounded-xl border">
                {clips
                  .filter(c => c.kind === kind)
                  .map(c => (
                    <li key={c.id} className="flex items-start gap-3 p-3">
                      {c.recordedAt ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-label="Nagrane" />
                      ) : (
                        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Brak nagrania" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{c.where}</p>
                        <p className="text-xs text-muted-foreground">{c.text}</p>
                      </div>
                      {c.recordedAt && (
                        <Button size="icon" variant="ghost" aria-label="Posłuchaj" onClick={() => listen(c)}>
                          <Play className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={working || !configured}
                        aria-label={c.recordedAt ? 'Nagraj od nowa' : 'Nagraj'}
                        title={c.recordedAt ? 'Nagraj od nowa' : 'Nagraj'}
                        onClick={() => record(c.id, !!c.recordedAt).catch(e => toast.error(e.message))}
                      >
                        {busyId === c.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : c.recordedAt ? (
                          <RotateCcw className="h-4 w-4" />
                        ) : (
                          <Mic className="h-4 w-4" />
                        )}
                      </Button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  )
}
