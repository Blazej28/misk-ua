'use client'

import { useRef, useState } from 'react'
import { FileUp, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { fmtAmount } from '@/lib/personal/format'
import { type Row, fmtDate } from '@/components/zus-clients/zus-clients-shared'

export function BalanceDialog({
  row,
  onClose,
  onSaved,
  today,
}: {
  row: Row
  onClose: () => void
  onSaved: () => Promise<void>
  today: string
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asOf, setAsOf] = useState(today)
  const [arrears, setArrears] = useState('')
  const [overpayment, setOverpayment] = useState('')
  const [note, setNote] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [warn, setWarn] = useState<string | null>(null)

  const readFile = async (file: File) => {
    setReading(true)
    setWarn(null)
    try {
      const fd = new FormData()
      fd.append('company_id', row.id)
      fd.append('file', file)
      const res = await fetch('/api/office/zus/read', { method: 'POST', body: fd })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || `Błąd ${res.status}`)
      setFileName(file.name)
      if (j.as_of) setAsOf(j.as_of)
      setArrears(j.arrears != null ? String(j.arrears).replace('.', ',') : '')
      setOverpayment(j.overpayment != null ? String(j.overpayment).replace('.', ',') : '')
      setNote(j.note ?? '')
      if (j.nip && row.nip && j.nip !== row.nip.replace(/\D/g, ''))
        setWarn(`Na dokumencie jest NIP ${j.nip}, a klient ma NIP ${row.nip}. Sprawdź, czy to właściwy klient.`)
      toast.success('Odczytano dokument – sprawdź kwoty i zapisz')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReading(false)
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      await api('/api/office/zus', {
        method: 'POST',
        body: JSON.stringify({
          action: 'balance',
          company_id: row.id,
          as_of: asOf,
          arrears,
          overpayment,
          note,
          source: fileName ? 'file' : 'manual',
          file_name: fileName,
        }),
      })
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!row.balance) return
    try {
      await api('/api/office/zus', {
        method: 'POST',
        body: JSON.stringify({ action: 'balance_delete', company_id: row.id, id: row.balance.id }),
      })
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Saldo w ZUS – {row.name}</DialogTitle>
          <DialogDescription>
            W eZUS (rola Płatnik lub pełnomocnik) pobierz „Stan rozliczeń” albo zaświadczenie o niezaleganiu i wgraj
            plik – AI odczyta kwoty. Plik nie jest zapisywany.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0]
              if (f) readFile(f)
              e.target.value = ''
            }}
          />
          <Button variant="outline" className="w-full" disabled={reading} onClick={() => fileRef.current?.click()}>
            {reading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}
            {reading ? 'Odczytuję…' : fileName ? `Odczytano: ${fileName}` : 'Wybierz PDF lub zdjęcie z eZUS'}
          </Button>
          {warn && (
            <p className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">
              {warn}
            </p>
          )}
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="zus-asof">Stan na dzień</Label>
              <Input id="zus-asof" type="date" value={asOf} onChange={e => setAsOf(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="zus-arrears">Zaległość (zł)</Label>
              <Input
                id="zus-arrears"
                inputMode="decimal"
                value={arrears}
                onChange={e => setArrears(e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="zus-over">Nadpłata (zł)</Label>
              <Input
                id="zus-over"
                inputMode="decimal"
                value={overpayment}
                onChange={e => setOverpayment(e.target.value)}
                placeholder="0,00"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="zus-note">Uwagi</Label>
            <Input
              id="zus-note"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="np. zaległość na FUS za październik"
            />
          </div>
          {row.balance && (
            <p className="text-xs text-muted-foreground">
              Ostatni odczyt: {fmtDate(row.balance.as_of)}, zaległość {fmtAmount(row.balance.arrears)} zł, nadpłata{' '}
              {fmtAmount(row.balance.overpayment)} zł
              {row.balance.note ? ` – ${row.balance.note}` : ''}.
            </p>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {row.balance ? (
            <Button variant="ghost" size="sm" onClick={remove}>
              <Trash2 className="mr-1 h-4 w-4" /> Usuń ostatni odczyt
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={save} disabled={saving || reading || !asOf}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz saldo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
