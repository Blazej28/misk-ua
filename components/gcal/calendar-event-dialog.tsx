'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CalendarPlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { GT } from '@/lib/gcal/texts'

/**
 * Okno „Dodaj do kalendarza”: formularz spotkania → Kalendarz Google zalogowanej osoby.
 * Z Poczty dostaje treść maila – MiSKa sama wpisuje termin, człowiek sprawdza i klika „Dodaj”.
 * Plik identyczny w PL, SK i UA (teksty: lib/gcal/texts.ts).
 */
export interface CalendarEventSource {
  subject?: string | null
  from?: string | null
  text?: string | null
}

interface Form {
  title: string
  date: string
  start: string
  end: string
  allDay: boolean
  location: string
  description: string
}

const today = () => new Date().toLocaleDateString('en-CA')
const empty = (): Form => ({
  title: '',
  date: today(),
  start: '',
  end: '',
  allDay: false,
  location: '',
  description: '',
})

export function CalendarEventDialog({
  open,
  onOpenChange,
  source,
  initial,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  source?: CalendarEventSource | null
  initial?: Partial<Form>
}) {
  const [form, setForm] = useState<Form>(empty)
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflicts, setConflicts] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notConnected, setNotConnected] = useState(false)
  const [hint, setHint] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setForm({ ...empty(), title: source?.subject ?? '', ...(initial ?? {}) })
    setConflicts(null)
    setError(null)
    setHint(null)
    setNotConnected(false)
    if (!source?.text) return
    let cancelled = false
    setReading(true)
    fetch('/api/kalendarz-google/z-tekstu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: source.subject, from: source.from, text: source.text.slice(0, 8000) }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled) return
        const s = d?.suggestion as {
          title: string | null
          date: string | null
          start: string | null
          end: string | null
          allDay: boolean
          location: string | null
          description: string | null
        } | null
        if (!s?.date) {
          setHint(GT.fNoDate)
          if (s?.title) setForm(f => ({ ...f, title: s.title! }))
          return
        }
        setForm(f => ({
          ...f,
          title: s.title || f.title,
          date: s.date!,
          start: s.start ?? '',
          end: s.end ?? '',
          allDay: s.allDay,
          location: s.location ?? '',
          description: s.description ?? '',
        }))
      })
      .catch(() => {})
      .finally(() => !cancelled && setReading(false))
    return () => {
      cancelled = true
    }
  }, [open, source, initial])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm(f => ({ ...f, [k]: v }))
    setConflicts(null)
    setError(null)
  }

  const send = async (check: boolean) => {
    const r = await fetch('/api/kalendarz-google/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...form,
        start: form.allDay ? null : form.start,
        end: form.allDay ? null : form.end || null,
        check,
      }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      if (d.code === 'not_connected' || d.code === 'expired') setNotConnected(true)
      throw new Error(d.error || GT.errGeneric)
    }
    return d
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      // najpierw sprawdzamy, czy termin jest wolny; drugi klik = „dodaj mimo to”
      if (conflicts === null && !form.allDay) {
        const c = await send(true)
        if (c.conflicts?.length) {
          setConflicts(c.conflicts)
          return
        }
      }
      const d = await send(false)
      toast.success(
        GT.added(d.title ?? form.title),
        d.link
          ? { action: { label: GT.openInGoogle, onClick: () => window.open(d.link, '_blank', 'noopener') } }
          : undefined,
      )
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-primary" /> {GT.addToCalendar}
          </DialogTitle>
          <DialogDescription>{GT.name}</DialogDescription>
        </DialogHeader>
        {reading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {GT.fReading}
          </div>
        ) : (
          <div className="space-y-3">
            {hint && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{hint}</p>}
            <div className="space-y-1">
              <Label htmlFor="gcal-title">{GT.fTitle}</Label>
              <Input id="gcal-title" value={form.title} onChange={e => set('title', e.target.value)} maxLength={200} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="gcal-date">{GT.fDate}</Label>
                <Input id="gcal-date" type="date" value={form.date} onChange={e => set('date', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="gcal-start">{GT.fStart}</Label>
                <Input
                  id="gcal-start"
                  type="time"
                  value={form.start}
                  disabled={form.allDay}
                  onChange={e => set('start', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="gcal-end">{GT.fEnd}</Label>
                <Input
                  id="gcal-end"
                  type="time"
                  value={form.end}
                  disabled={form.allDay}
                  onChange={e => set('end', e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.allDay} onChange={e => set('allDay', e.target.checked)} />{' '}
              {GT.fAllDay}
            </label>
            <div className="space-y-1">
              <Label htmlFor="gcal-loc">{GT.fLocation}</Label>
              <Input
                id="gcal-loc"
                value={form.location}
                onChange={e => set('location', e.target.value)}
                maxLength={300}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gcal-desc">{GT.fDescription}</Label>
              <Textarea
                id="gcal-desc"
                rows={3}
                value={form.description}
                onChange={e => set('description', e.target.value)}
                maxLength={4000}
              />
            </div>
            {conflicts && conflicts.length > 0 && (
              <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {GT.fConflict(conflicts.join('; '))}
              </p>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            {notConnected && (
              <Button asChild variant="outline" size="sm">
                <Link href="/integrations/kalendarz-google">{GT.connect}</Link>
              </Button>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {GT.fCancel}
          </Button>
          <Button
            onClick={save}
            disabled={busy || reading || !form.title.trim() || !form.date || (!form.allDay && !form.start)}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {GT.fSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
