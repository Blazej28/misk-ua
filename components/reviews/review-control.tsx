'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Eye } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { REVIEW_LABEL, latestBySource, type DocReview } from '@/lib/reviews/core'

type Staff = { id: string; name: string }

/** Prośby o sprawdzenie plików firmy (np. JPK_V7) – raz na stronę. */
export function useReviews(companyId: string | undefined, source: string) {
  const [reviews, setReviews] = useState<DocReview[]>([])
  const [staff, setStaff] = useState<Staff[]>([])
  const [me, setMe] = useState('')
  const reload = useCallback(async () => {
    if (!companyId) return
    const r = await fetch(`/api/reviews?company_id=${encodeURIComponent(companyId)}&source=${source}`, {
      cache: 'no-store',
    })
    const d = r.ok ? await r.json() : null
    setReviews(d?.reviews ?? [])
    setStaff(d?.staff ?? [])
    setMe(d?.me ?? '')
  }, [companyId, source])
  useEffect(() => {
    reload()
  }, [reload])
  const latest = useMemo(() => latestBySource(reviews), [reviews])
  return { latest, staff, me, reload }
}

const STYLE: Record<string, string> = {
  requested: 'border-amber-300 text-amber-700',
  approved: 'border-emerald-300 text-emerald-700',
  changes: 'border-red-300 text-red-700',
}

/** Znaczek i przycisk „Druga para oczu” przy pliku. */
export function ReviewControl({
  companyId,
  source,
  sourceId,
  label,
  review,
  staff,
  me,
  onChange,
}: {
  companyId: string
  source: string
  sourceId: string
  label: string
  review: DocReview | undefined
  staff: Staff[]
  me: string
  onChange: () => void
}) {
  const [open, setOpen] = useState(false)
  const [reviewer, setReviewer] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const others = staff.filter(s => s.id !== me)
  const name = (id: string) => staff.find(s => s.id === id)?.name ?? 'osoba z biura'
  const mineToCheck = review?.status === 'requested' && review.reviewer_id === me

  const post = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      const r = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, ...body }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
      toast.success(ok)
      setOpen(false)
      setNote('')
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title = review
    ? review.status === 'requested'
      ? `${REVIEW_LABEL.requested}: ${name(review.reviewer_id)}`
      : `${REVIEW_LABEL[review.status]} (${name(review.reviewer_id)})${review.note ? `: ${review.note}` : ''}`
    : 'Poproś drugą osobę o sprawdzenie'

  return (
    <>
      {review && (
        <Badge
          variant="outline"
          className={`mr-1 cursor-pointer ${STYLE[review.status] ?? ''}`}
          title={title}
          onClick={() => setOpen(true)}
        >
          {REVIEW_LABEL[review.status]}
        </Badge>
      )}
      {(!review || mineToCheck || review.status !== 'requested') && others.length > 0 && (
        <Button
          variant="ghost"
          size="icon"
          title={mineToCheck ? 'Sprawdź plik' : 'Druga para oczu'}
          onClick={() => setOpen(true)}
        >
          <Eye className="h-4 w-4" />
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Druga para oczu</DialogTitle>
            <DialogDescription>{label}</DialogDescription>
          </DialogHeader>
          {review && (
            <div className="rounded-md border p-2 text-sm">
              <div>
                {REVIEW_LABEL[review.status]} · sprawdza: {name(review.reviewer_id)} · prosi:{' '}
                {name(review.requested_by)}
              </div>
              {review.request_note && (
                <div className="text-xs text-muted-foreground">Prośba: {review.request_note}</div>
              )}
              {review.note && <div className="text-xs">Uwagi: {review.note}</div>}
            </div>
          )}
          {mineToCheck ? (
            <div className="space-y-2">
              <Label htmlFor="rv-note" className="text-xs">
                Uwagi (przy „Do poprawy” – co poprawić)
              </Label>
              <Textarea id="rv-note" value={note} onChange={e => setNote(e.target.value)} rows={3} />
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  disabled={busy || !note.trim()}
                  onClick={() =>
                    post({ action: 'decide', id: review!.id, status: 'changes', note }, 'Oznaczono „Do poprawy”')
                  }
                >
                  Do poprawy
                </Button>
                <Button
                  disabled={busy}
                  onClick={() =>
                    post({ action: 'decide', id: review!.id, status: 'approved', note: note || null }, 'Sprawdzone')
                  }
                >
                  Sprawdzone
                </Button>
              </DialogFooter>
            </div>
          ) : review?.status === 'requested' ? (
            review.requested_by === me && (
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => post({ action: 'cancel', id: review.id }, 'Prośba odwołana')}
                >
                  Odwołaj prośbę
                </Button>
              </DialogFooter>
            )
          ) : (
            <div className="space-y-2">
              <Label className="text-xs">Kto ma sprawdzić</Label>
              <Select value={reviewer} onValueChange={setReviewer}>
                <SelectTrigger aria-label="Kto ma sprawdzić">
                  <SelectValue placeholder="Wybierz osobę z biura" />
                </SelectTrigger>
                <SelectContent>
                  {others.map(s => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Label htmlFor="rv-req" className="text-xs">
                Uwaga dla osoby sprawdzającej (opcjonalnie)
              </Label>
              <Textarea id="rv-req" value={note} onChange={e => setNote(e.target.value)} rows={2} />
              <DialogFooter className="gap-2">
                {review?.status === 'changes' && review.requested_by === me && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => post({ action: 'cancel', id: review.id }, 'Zamknięto uwagi')}
                  >
                    Poprawione, zamknij
                  </Button>
                )}
                <Button
                  disabled={busy || !reviewer}
                  onClick={() =>
                    post(
                      {
                        action: 'request',
                        source,
                        source_id: sourceId,
                        label,
                        reviewer_id: reviewer,
                        note: note || null,
                      },
                      'Wysłano prośbę o sprawdzenie',
                    )
                  }
                >
                  Poproś o sprawdzenie
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
