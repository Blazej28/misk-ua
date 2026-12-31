'use client'

import { useEffect, useRef, useState } from 'react'
import { MessageSquareText, ThumbsDown, ThumbsUp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/** Ocena odpowiedzi MiSKi (łapki i komentarz) – trafia do panelu superadmina. */
export function AnswerFeedback({ answerId }: { answerId: string }) {
  const [rating, setRating] = useState<1 | -1 | null>(null)
  const [open, setOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const fieldRef = useRef<HTMLTextAreaElement>(null)

  // Po otwarciu pola przewiń czat tak, żeby było widać pole z przyciskiem „Wyślij”,
  // i ustaw w nim kursor. Drugie przewinięcie po chwili – na telefonie po
  // wysunięciu klawiatury zmienia się wysokość ekranu.
  useEffect(() => {
    if (!open) return
    const el = fieldRef.current
    if (!el) return
    const show = () => el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const t1 = window.setTimeout(() => {
      show()
      el.focus({ preventScroll: true })
    }, 50)
    const t2 = window.setTimeout(show, 400)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
  }, [open])

  const send = async (patch: { rating?: 1 | -1 | null; comment?: string }) => {
    setBusy(true)
    try {
      const r = await fetch('/api/si-msk/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answerId, ...patch }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Nie udało się zapisać oceny')
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const rate = async (v: 1 | -1) => {
    const next = rating === v ? null : v
    if (await send({ rating: next })) {
      setRating(next)
      if (next === -1) {
        setOpen(true)
        toast.success('Oznaczono jako błędną. Napisz, co było nie tak – to pomoże poprawić MiSKę.')
      }
    }
  }

  return (
    <div className="mt-2 border-t border-foreground/10 pt-2 text-xs text-muted-foreground">
      <div className="flex items-center gap-1">
        <span className="mr-1">Czy odpowiedź jest dobra?</span>
        <button
          type="button"
          onClick={() => rate(1)}
          disabled={busy}
          aria-label="Dobra odpowiedź"
          title="Dobra odpowiedź"
          aria-pressed={rating === 1}
          className={`rounded p-1 hover:bg-background ${rating === 1 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}
        >
          <ThumbsUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => rate(-1)}
          disabled={busy}
          aria-label="Błędna odpowiedź"
          title="Błędna odpowiedź"
          aria-pressed={rating === -1}
          className={`rounded p-1 hover:bg-background ${rating === -1 ? 'text-red-600' : ''}`}
        >
          <ThumbsDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="ml-1 flex items-center gap-1 rounded px-1 py-0.5 hover:bg-background"
        >
          <MessageSquareText className="h-3.5 w-3.5" />
          {saved ? 'Komentarz zapisany' : rating === -1 ? 'Opisz błąd' : 'Komentarz'}
        </button>
      </div>
      {open && (
        <div className="mt-2 flex items-end gap-2">
          <Textarea
            ref={fieldRef}
            value={comment}
            onChange={e => setComment(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Co było nie tak? Np. zła kwota, zły termin, odpowiedź nie na temat…"
            className="bg-background text-xs"
          />
          <Button
            size="sm"
            disabled={busy || !comment.trim()}
            onClick={async () => {
              if (await send({ comment })) {
                setSaved(true)
                setOpen(false)
                toast.success('Dziękujemy, komentarz trafi do zespołu')
              }
            }}
          >
            Wyślij
          </Button>
        </div>
      )}
    </div>
  )
}
