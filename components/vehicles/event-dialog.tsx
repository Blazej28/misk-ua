'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { EVENT_KINDS, EVENT_LABEL, type EventKind, type VehicleEvent } from '@/lib/vehicles/core'
import { todayInCountry } from '@/lib/today'

const today = () => todayInCountry()

/** Ręczny wpis do historii auta albo poprawka wpisu (np. przebiegu odczytanego przez AI). */
export function VehicleEventDialog({
  open,
  onOpenChange,
  vehicleId,
  event,
  defaultKind = 'oil',
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  vehicleId: string
  event?: VehicleEvent | null
  defaultKind?: EventKind
  onSaved: () => void
}) {
  const [f, setF] = useState({
    kind: defaultKind as string,
    event_date: today(),
    odometer: '',
    liters: '',
    amount: '',
    station: '',
    notes: '',
    next_inspection_date: '',
  })
  const [fullTank, setFullTank] = useState(true)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  useEffect(() => {
    if (!open) return
    setF({
      kind: event?.kind ?? defaultKind,
      event_date: event?.event_date ?? today(),
      odometer: event?.odometer?.toString() ?? '',
      liters: event?.liters?.toString() ?? '',
      amount: event?.amount?.toString() ?? '',
      station: event?.station ?? '',
      notes: event?.notes ?? '',
      next_inspection_date: '',
    })
    setFullTank(event?.full_tank ?? true)
    setFile(null)
  }, [open, event, defaultKind])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF(x => ({ ...x, [k]: e.target.value }))

  const save = async () => {
    setBusy(true)
    try {
      // Załącznik (np. faktura z warsztatu) trafia do „Moje dokumenty” z autem i do wpisu
      let documentId: string | undefined
      if (file) {
        const fd = new FormData()
        fd.set('file', file)
        fd.set(
          'title',
          `${EVENT_LABEL[f.kind as EventKind] ?? 'Dokument'} ${f.event_date.split('-').reverse().join('.')}`,
        )
        const up = await fetch(`/api/vehicles/${vehicleId}/documents`, { method: 'POST', body: fd })
        const ud = await up.json().catch(() => ({}))
        if (!up.ok) throw new Error(ud.error || 'Nie wgrano pliku')
        documentId = ud.document.id
      }
      const body = {
        ...f,
        full_tank: fullTank,
        ...(event ? { status: 'done' } : {}),
        ...(documentId ? { document_id: documentId } : {}),
      }
      const res = await fetch(event ? `/api/vehicles/events/${event.id}` : `/api/vehicles/${vehicleId}/events`, {
        method: event ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie zapisano')
      toast.success('Zapisano')
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{event ? 'Popraw wpis' : 'Dodaj wpis'}</DialogTitle>
          <DialogDescription>Wymiana oleju i przegląd aktualizują przypomnienia auta.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Rodzaj</Label>
            <Select value={f.kind} onValueChange={v => setF(x => ({ ...x, kind: v }))}>
              <SelectTrigger aria-label="Rodzaj">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EVENT_KINDS.map(k => (
                  <SelectItem key={k} value={k}>
                    {EVENT_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Data</Label>
            <Input aria-label="Data" type="date" value={f.event_date} onChange={set('event_date')} />
          </div>
          <div className="space-y-1.5">
            <Label>Przebieg (km)</Label>
            <Input aria-label="Przebieg (km)" inputMode="numeric" value={f.odometer} onChange={set('odometer')} />
          </div>
          <div className="space-y-1.5">
            <Label>Kwota brutto (грн)</Label>
            <Input aria-label="Kwota brutto (грн)" inputMode="decimal" value={f.amount} onChange={set('amount')} />
          </div>
          {f.kind === 'fuel' && (
            <>
              <div className="space-y-1.5">
                <Label>Litry</Label>
                <Input aria-label="Litry" inputMode="decimal" value={f.liters} onChange={set('liters')} />
              </div>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <Checkbox checked={fullTank} onCheckedChange={v => setFullTank(v === true)} /> Do pełna
              </label>
            </>
          )}
          {f.kind === 'inspection' && !event && (
            <div className="col-span-2 space-y-1.5">
              <Label>Następny przegląd do</Label>
              <Input
                aria-label="Następny przegląd do"
                type="date"
                value={f.next_inspection_date}
                onChange={set('next_inspection_date')}
              />
            </div>
          )}
          <div className="col-span-2 space-y-1.5">
            <Label>{f.kind === 'fuel' ? 'Stacja' : 'Warsztat / sprzedawca'}</Label>
            <Input
              aria-label={f.kind === 'fuel' ? 'Stacja' : 'Warsztat / sprzedawca'}
              value={f.station}
              onChange={set('station')}
            />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>Uwagi</Label>
            <Textarea aria-label="Uwagi" rows={2} value={f.notes} onChange={set('notes')} />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>
              {event?.receipt_url
                ? 'Zmień załącznik (faktura, paragon, protokół)'
                : 'Załącznik (faktura, paragon, protokół) — opcjonalnie'}
            </Label>
            <Input
              aria-label={
                event?.receipt_url
                  ? 'Zmień załącznik (faktura, paragon, protokół)'
                  : 'Załącznik (faktura, paragon, protokół) — opcjonalnie'
              }
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={e => setFile(e.target.files?.[0] ?? null)}
            />
            {event?.receipt_url && !file && (
              <a
                href={event.receipt_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-primary hover:underline"
              >
                Obecny załącznik: {event.receipt_name ?? 'otwórz'}
              </a>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
