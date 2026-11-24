'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Eye, FileSignature, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Worker } from '@/lib/hr/attendance/types'
import { api } from '@/components/invoicing/api'
import { openWorkerFile } from '@/components/hr/worker-documents'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect } from '@/components/ui/searchable-select'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date())
const repKey = (companyId: string) => `contract-generator:${companyId}`

function remembered(companyId: string): { representative?: string; payment?: 'cash' | 'transfer'; payment_days?: string } {
  try {
    return JSON.parse(localStorage.getItem(repKey(companyId)) ?? '{}')
  } catch {
    return {}
  }
}

/**
 * Generator umowy zlecenia na wzorze firmy: dane firmy i osoby z kartoteki, numer, daty, stawka.
 * PDF ma zawsze jedną stronę. Po zapisaniu umowa trafia do dokumentów osoby ze stanem „do podpisu”.
 */
export function ContractGenerator({
  companyId,
  workers,
  workerId,
  onClose,
  onSaved,
}: {
  companyId: string
  workers: Worker[]
  workerId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [id, setId] = useState(workerId)
  const w = workers.find(x => x.id === id)
  const mem = remembered(companyId)
  const [form, setForm] = useState({
    number: '',
    contract_date: today(),
    place: '',
    representative: mem.representative ?? '',
    subject: '',
    start: today(),
    end: '',
    rate_mode: 'minimum' as 'minimum' | 'amount',
    hourly_rate: '',
    payment: mem.payment ?? ('cash' as 'cash' | 'transfer'),
    payment_days: mem.payment_days ?? '7',
  })
  const [busy, setBusy] = useState<'preview' | 'save' | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    api<{ number: string; place: string; subject: string }>(`/api/hr/contracts/generate?companyId=${encodeURIComponent(companyId)}`)
      .then(r => setForm(f => ({ ...f, number: f.number || r.number, place: f.place || r.place, subject: f.subject || r.subject })))
      .catch(e => toast.error((e as Error).message))
      .finally(() => setLoaded(true))
  }, [companyId])

  useEffect(() => {
    if (w?.hourly_rate) setForm(f => ({ ...f, hourly_rate: String(w.hourly_rate) }))
  }, [w])

  const sorted = useMemo(
    () => [...workers].filter(x => x.active || x.id === workerId).sort((a, b) => a.last_name.localeCompare(b.last_name, 'pl') || a.first_name.localeCompare(b.first_name, 'pl')),
    [workers, workerId],
  )
  const missing = w ? [!w.pesel && 'PESEL', !w.address && 'adres'].filter(Boolean) : []

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  const body = (action: 'preview' | 'save') =>
    JSON.stringify({
      company_id: companyId,
      worker_id: id,
      action,
      number: form.number,
      contract_date: form.contract_date,
      place: form.place,
      representative: form.representative,
      subject: form.subject,
      start: form.start,
      end: form.end || null,
      hourly_rate: form.rate_mode === 'amount' ? Number(form.hourly_rate.replace(',', '.')) || null : null,
      payment: form.payment,
      payment_days: Number(form.payment_days) || 7,
    })

  const check = () => {
    if (!w) return 'Wybierz osobę'
    if (!form.number.trim()) return 'Wpisz numer umowy'
    if (!form.place.trim()) return 'Wpisz miejscowość'
    if (form.end && form.end < form.start) return 'Koniec umowy jest przed jej początkiem'
    if (form.rate_mode === 'amount' && !(Number(form.hourly_rate.replace(',', '.')) > 0)) return 'Wpisz stawkę za godzinę'
    return null
  }

  const preview = async () => {
    const err = check()
    if (err) return toast.error(err)
    setBusy('preview')
    try {
      const res = await fetch('/api/hr/contracts/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body('preview') })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Nie udało się przygotować podglądu')
      const url = URL.createObjectURL(await res.blob())
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    const err = check()
    if (err) return toast.error(err)
    setBusy('save')
    try {
      const r = await api<{ document_id: string }>('/api/hr/contracts/generate', { method: 'POST', body: body('save') })
      try {
        localStorage.setItem(repKey(companyId), JSON.stringify({ representative: form.representative, payment: form.payment, payment_days: form.payment_days }))
      } catch {}
      toast.success('Umowa zapisana w kartotece ze stanem „do podpisu”. Wydrukuj ją w dwóch egzemplarzach.')
      await openWorkerFile(r.document_id).catch(() => {})
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Wygeneruj umowę zlecenia</DialogTitle>
          <DialogDescription>
            Dane firmy i zleceniobiorcy program bierze z kartoteki. Umowa mieści się na jednej stronie A4. Po zapisaniu trafia do dokumentów osoby ze stanem „do podpisu”.
          </DialogDescription>
        </DialogHeader>
        {!loaded ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Zleceniobiorca</Label>
              <SearchableSelect
                aria-label="Zleceniobiorca"
                value={id}
                onChange={setId}
                placeholder="Wybierz osobę z kartoteki"
                searchPlaceholder="Szukaj po imieniu lub nazwisku…"
                emptyText="Brak osoby o takim nazwisku"
                className={id ? '' : 'text-muted-foreground'}
                options={sorted.map(x => ({ value: x.id, label: `${x.last_name} ${x.first_name}` }))}
              />
              {missing.length > 0 && (
                <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" /> W kartotece brakuje: {missing.join(' i ')}. Umowa będzie miała puste miejsce do wpisania ręcznie albo{' '}
                  <Link className="underline" href={`/hr/attendance?tab=workers&edit=${id}`}>
                    uzupełnij kartotekę
                  </Link>
                  .
                </p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Numer umowy</Label>
                <Input value={form.number} onChange={set('number')} />
              </div>
              <div className="space-y-1.5">
                <Label>Data zawarcia</Label>
                <Input type="date" value={form.contract_date} onChange={set('contract_date')} />
              </div>
              <div className="space-y-1.5">
                <Label>Miejscowość</Label>
                <Input value={form.place} onChange={set('place')} />
              </div>
              <div className="space-y-1.5">
                <Label>Obowiązuje od</Label>
                <Input type="date" value={form.start} onChange={set('start')} />
              </div>
              <div className="space-y-1.5">
                <Label>Obowiązuje do</Label>
                <Input type="date" value={form.end} onChange={set('end')} />
                <p className="text-xs text-muted-foreground">puste = na czas nieokreślony</p>
              </div>
              <div className="space-y-1.5">
                <Label>Firmę reprezentuje</Label>
                <Input value={form.representative} onChange={set('representative')} placeholder="np. imię i nazwisko właściciela" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Przedmiot umowy (§1)</Label>
              <Textarea rows={2} value={form.subject} onChange={set('subject')} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Wynagrodzenie (§3)</Label>
                <Select value={form.rate_mode} onValueChange={v => setForm(f => ({ ...f, rate_mode: v as 'minimum' | 'amount' }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="minimum">Minimalna stawka godzinowa (jak we wzorze)</SelectItem>
                    <SelectItem value="amount">Kwota za godzinę</SelectItem>
                  </SelectContent>
                </Select>
                {form.rate_mode === 'amount' && (
                  <div className="flex items-center gap-2">
                    <Input className="w-28" inputMode="decimal" value={form.hourly_rate} onChange={set('hourly_rate')} />
                    <span className="text-sm text-muted-foreground">zł brutto / h</span>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Wypłata</Label>
                <div className="flex gap-2">
                  <Select value={form.payment} onValueChange={v => setForm(f => ({ ...f, payment: v as 'cash' | 'transfer' }))}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Gotówką</SelectItem>
                      <SelectItem value="transfer">Przelewem</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input className="w-20" inputMode="numeric" value={form.payment_days} onChange={set('payment_days')} />
                  <span className="self-center whitespace-nowrap text-sm text-muted-foreground">dni od rachunku</span>
                </div>
              </div>
            </div>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!busy}>
            Anuluj
          </Button>
          <Button variant="outline" onClick={preview} disabled={!!busy || !w}>
            {busy === 'preview' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />} Podgląd
          </Button>
          <Button onClick={save} disabled={!!busy || !w}>
            {busy === 'save' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSignature className="mr-2 h-4 w-4" />} Zapisz i pobierz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
