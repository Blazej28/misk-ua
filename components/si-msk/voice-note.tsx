'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { toast } from 'sonner'
import { PANEL_VOICE_MAX_SECONDS } from '@/lib/voice/voice-core'
import { cn } from '@/lib/utils'

/**
 * Wiadomość głosowa w czacie MiSKI (panel): nagranie trafia na serwer (prywatny magazyn nagrań),
 * jest przepisywane w języku wersji i idzie przez ten sam router co pytania tekstem.
 * - „zapytaj księgową…” → nagranie i transkrypcja od razu do księgowej (Wiadomości),
 * - polecenie z kwotą, numerem, kontrahentem albo inną firmą → transkrypcja w polu pytania do sprawdzenia,
 * - reszta → wysyłane jak zwykłe pytanie.
 * To jedyny przycisk głosowy w czacie MiSKI (zastąpił osobne dyktowanie, które myliło się z nagraniem).
 * Działa w każdej przeglądarce z mikrofonem, także w Firefoksie.
 */

export interface VoiceNoteResult {
  id: string | null
  transcript: string
  intent: string | null
  needsConfirmation: boolean
  hint: string | null
}

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) {
    if (MediaRecorder.isTypeSupported?.(m)) return m
  }
  return ''
}

export function voiceNoteSupported() {
  return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

export function VoiceNoteButton({
  companyId,
  disabled,
  onAsk,
  onDraft,
  onInfo,
  onVoiceQuestion,
  className,
}: {
  companyId: string
  disabled?: boolean
  /** Transkrypcja bez wątpliwości – wyślij jako pytanie */
  onAsk: (text: string) => void
  /** Wywoływane przed onAsk – odpowiedź na pytanie zadane głosem MiSKA czyta na głos */
  onVoiceQuestion?: () => void
  /** Transkrypcja do sprawdzenia – wstaw do pola pytania, `hint` pokaż jako odpowiedź MiSKI */
  onDraft: (text: string, hint: string | null) => void
  /** Informacja do czatu (np. przekazano księgowej): pytanie (transkrypcja) i odpowiedź */
  onInfo: (question: string, answer: string) => void
  className?: string
}) {
  const [supported, setSupported] = useState(false)
  const [state, setState] = useState<'idle' | 'recording' | 'sending'>('idle')
  const [seconds, setSeconds] = useState(0)
  const rec = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const cb = useRef({ onAsk, onDraft, onInfo, onVoiceQuestion })
  cb.current = { onAsk, onDraft, onInfo, onVoiceQuestion }

  useEffect(() => {
    setSupported(voiceNoteSupported())
    return () => {
      if (timer.current) clearInterval(timer.current)
      rec.current?.stream.getTracks().forEach(t => t.stop())
    }
  }, [])

  const upload = useCallback(
    async (blob: Blob) => {
      setState('sending')
      try {
        const fd = new FormData()
        const type = blob.type || 'audio/webm'
        fd.append('companyId', companyId)
        fd.append('file', new File([blob], `nagranie.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`, { type }))
        const r = await fetch('/api/voice/messages', { method: 'POST', body: fd })
        const d = await r.json().catch(() => ({}))
        if (!r.ok || !d.transcript) throw new Error(d.error || 'Не вдалося розшифрувати запис')
        const res = d as VoiceNoteResult
        if (res.intent === 'accountant' && res.id) {
          const f = await fetch(`/api/voice/messages/${res.id}/forward`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
          const fdj = await f.json().catch(() => ({}))
          if (!f.ok) throw new Error(fdj.error || 'Не вдалося передати запис бухгалтеру')
          cb.current.onInfo(`🎤 ${res.transcript}`, fdj.message || '✉️')
        } else if (res.needsConfirmation) {
          cb.current.onDraft(res.transcript, res.hint)
        } else {
          cb.current.onVoiceQuestion?.()
          cb.current.onAsk(res.transcript)
        }
      } catch (e) {
        toast.error((e as Error).message)
      } finally {
        setState('idle')
      }
    },
    [companyId],
  )

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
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
        const blob = new Blob(chunks.current, { type: (r.mimeType || mime || 'audio/webm').split(';')[0] })
        rec.current = null
        if (blob.size < 1500) {
          setState('idle')
          toast.error('Запис занадто короткий')
          return
        }
        void upload(blob)
      }
      rec.current = r
      r.start(1000)
      setSeconds(0)
      setState('recording')
      const started = Date.now()
      timer.current = setInterval(() => {
        const s = Math.floor((Date.now() - started) / 1000)
        setSeconds(s)
        if (s >= PANEL_VOICE_MAX_SECONDS) stop()
      }, 500)
    } catch {
      toast.error('Немає доступу до мікрофона. Дозвольте мікрофон у браузері і спробуйте ще раз.')
      setState('idle')
    }
  }, [stop, upload])

  if (!supported) return null
  const recording = state === 'recording'
  const label = recording ? 'Завершити і надіслати' : 'Скажіть питання або доручення'
  return (
    <button
      type="button"
      onClick={() => (recording ? stop() : start())}
      disabled={state === 'sending' || (disabled && !recording)}
      aria-label={label}
      title={recording ? label : 'Скажіть питання або доручення (напр. „перевір ПДВ”, „виставити рахунок…”, „запитай бухгалтера…”). Натисніть ще раз, щоб надіслати.'}
      className={cn(
        'relative flex h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40',
        recording && 'bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-950/40',
        className,
      )}
    >
      {state === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" /> : recording ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
      {recording && <span className="text-[11px] tabular-nums">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</span>}
    </button>
  )
}
