'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Camera, CloudOff, Copy, Loader2, Mic, Send, Square, Trash2, Wifi } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { PANEL_VOICE_MAX_SECONDS } from '@/lib/voice/voice-core'
import {
  addOfflineItem,
  listOfflineItems,
  offlineCompany,
  onOfflineChange,
  PENDING_ASK_KEY,
  removeOfflineItem,
  type OfflineItem,
} from '@/lib/offline/queue'
import { flushOfflineQueue } from '@/lib/offline/sync'
import { useOnline } from '@/components/offline/use-online'

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported?.(m)) return m
  }
  return ''
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Preview({ item }: { item: OfflineItem }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!item.blob) return
    const u = URL.createObjectURL(item.blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [item.blob])
  if (!url) return null
  if (item.kind === 'voice') return <audio controls src={url} className="h-9 w-full max-w-xs" />
  if (item.blob?.type.startsWith('image/'))
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="Zdjęcie dokumentu" className="h-20 w-16 rounded border object-cover" />
  return <span className="text-xs text-muted-foreground">PDF</span>
}

/**
 * Tryb offline: nagrywanie, zdjęcia dokumentów i notatki/polecenia bez internetu.
 * Wszystko zostaje w pamięci tego urządzenia, a nagrania i zdjęcia wysyłają się same, gdy wróci internet.
 */
export function OfflineWorkspace() {
  const online = useOnline()
  const [company, setCompany] = useState<ReturnType<typeof offlineCompany>>(null)
  const [items, setItems] = useState<OfflineItem[]>([])
  const [note, setNote] = useState('')
  const [rec, setRec] = useState<'idle' | 'recording'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [sending, setSending] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const reload = useCallback(() => {
    void listOfflineItems(offlineCompany()?.userId).then(setItems)
  }, [])

  useEffect(() => {
    setCompany(offlineCompany())
    reload()
    const off = onOfflineChange(reload)
    return () => {
      off()
      if (timer.current) clearInterval(timer.current)
      recorder.current?.stream.getTracks().forEach(t => t.stop())
    }
  }, [reload])

  const save = useCallback(
    async (item: Omit<OfflineItem, 'id' | 'createdAt' | 'companyId' | 'companyName'>, ok: string) => {
      if (!company) return
      try {
        await addOfflineItem({ ...item, companyId: company.id, companyName: company.name, userId: company.userId })
        toast.success(ok)
      } catch (e) {
        toast.error(`Nie udało się zapisać w urządzeniu: ${(e as Error).message}`)
      }
    },
    [company],
  )

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop()
  }, [])

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = pickMime()
      const r = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
      chunks.current = []
      r.ondataavailable = e => e.data.size && chunks.current.push(e.data)
      r.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        recorder.current = null
        setRec('idle')
        const blob = new Blob(chunks.current, { type: (r.mimeType || mime || 'audio/webm').split(';')[0] })
        if (blob.size < 1500) {
          toast.error('Запис занадто короткий')
          return
        }
        void save({ kind: 'voice', blob }, 'Nagranie zapisane w urządzeniu')
      }
      recorder.current = r
      r.start(1000)
      setSeconds(0)
      setRec('recording')
      const started = Date.now()
      timer.current = setInterval(() => {
        const s = Math.floor((Date.now() - started) / 1000)
        setSeconds(s)
        if (s >= PANEL_VOICE_MAX_SECONDS) stop()
      }, 500)
    } catch {
      toast.error('Brak dostępu do mikrofonu. Zezwól na mikrofon w przeglądarce i spróbuj ponownie.')
    }
  }, [save, stop])

  const onFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      await save({ kind: 'photo', blob: f, name: f.name }, 'Zdjęcie zapisane w urządzeniu')
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const sendNow = async () => {
    setSending(true)
    const { sent, failed } = await flushOfflineQueue(offlineCompany()?.userId)
    setSending(false)
    if (sent) toast.success(`Wysłano: ${sent}`)
    if (failed) toast.error(`Nie udało się wysłać: ${failed} (szczegóły na liście)`)
    if (!sent && !failed) toast.info(navigator.onLine ? 'Nie ma nic do wysłania' : 'Nadal brak internetu')
  }

  const askMiska = (item: OfflineItem) => {
    try {
      sessionStorage.setItem(PENDING_ASK_KEY, item.text ?? '')
    } catch {
      /* prywatne okno */
    }
    void removeOfflineItem(item.id).finally(() => window.location.assign('/'))
  }

  const toSend = items.filter(i => i.kind !== 'note' && !i.error).length
  const notes = items.filter(i => i.kind === 'note')

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-4 p-4">
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">MiSK – tryb offline</h1>
          {company?.name && <p className="text-sm text-muted-foreground">Firma: {company.name}</p>}
        </div>
        <span
          className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${online ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}
        >
          {online ? <Wifi className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
          {online ? 'Jest internet' : 'Brak internetu'}
        </span>
      </header>

      <p className="rounded-lg border bg-muted/40 p-3 text-sm">
        Bez internetu możesz nagrywać, robić zdjęcia dokumentów i zapisywać notatki lub polecenia. Wszystko zostaje{' '}
        <strong>tylko w tym urządzeniu</strong>. Gdy wróci internet, nagrania i zdjęcia wyślą się same (nagrania trafią
        do „Wiadomości głosowych”, zdjęcia do „Moich dokumentów”). Notatki wysyłasz do MiSKi sam przyciskiem „Zapytaj
        MiSKę”.
      </p>

      {!company ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Najpierw zaloguj się raz w tym urządzeniu z internetem i wybierz firmę – tryb offline zapisuje rzeczy do
          ostatnio wybranej firmy.
        </p>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2">
            <Button
              size="lg"
              variant={rec === 'recording' ? 'destructive' : 'default'}
              className="h-16 text-base"
              onClick={() => (rec === 'recording' ? stop() : start())}
            >
              {rec === 'recording' ? (
                <>
                  <Square className="mr-2 h-5 w-5 fill-current" />
                  Zakończ nagranie {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </>
              ) : (
                <>
                  <Mic className="mr-2 h-5 w-5" />
                  Nagraj
                </>
              )}
            </Button>
            <Button size="lg" variant="outline" className="h-16 text-base" onClick={() => fileRef.current?.click()}>
              <Camera className="mr-2 h-5 w-5" />
              Zdjęcie dokumentu
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              multiple
              hidden
              onChange={e => void onFiles(e.target.files)}
            />
          </section>

          <section className="space-y-2">
            <Textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Notatka albo polecenie dla MiSKi, np. „wystaw fakturę dla …”, „dodaj koszt 450 грн do projektu …”"
              rows={3}
            />
            <Button
              variant="secondary"
              disabled={!note.trim()}
              onClick={() => {
                void save({ kind: 'note', text: note.trim().slice(0, 4000) }, 'Notatka zapisana w urządzeniu')
                setNote('')
              }}
            >
              Zapisz notatkę
            </Button>
          </section>
        </>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Zapisane w tym urządzeniu ({items.length})</h2>
          {toSend > 0 && (
            <Button size="sm" onClick={sendNow} disabled={!online || sending}>
              {sending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
              Wyślij teraz ({toSend})
            </Button>
          )}
        </div>
        {items.length === 0 && <p className="text-sm text-muted-foreground">Nic nie czeka na wysłanie.</p>}
        <ul className="space-y-2">
          {items.map(item => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs text-muted-foreground">
                  {item.kind === 'voice' ? 'Nagranie' : item.kind === 'photo' ? 'Dokument' : 'Notatka'} ·{' '}
                  {fmt(item.createdAt)}
                  {item.companyName && company?.id !== item.companyId ? ` · ${item.companyName}` : ''}
                </div>
                {item.text && <p className="whitespace-pre-wrap break-words">{item.text}</p>}
                <Preview item={item} />
                {item.error && <p className="text-xs text-red-600">Nie wysłano: {item.error}</p>}
              </div>
              <div className="flex gap-1">
                {item.kind === 'note' && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Kopiuj"
                      onClick={() =>
                        navigator.clipboard?.writeText(item.text ?? '').then(() => toast.success('Skopiowano'))
                      }
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button size="sm" variant="outline" disabled={!online} onClick={() => askMiska(item)}>
                      Zapytaj MiSKę
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  title="Usuń"
                  onClick={() => {
                    if (confirm('Usunąć? Tego nie da się cofnąć.')) void removeOfflineItem(item.id)
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {notes.length > 0 && !online && (
          <p className="text-xs text-muted-foreground">Notatki wyślesz do MiSKi, gdy wróci internet.</p>
        )}
      </section>

      {online && (
        <Link href="/" className="text-center text-sm text-primary underline">
          Wróć do aplikacji
        </Link>
      )}
    </div>
  )
}
