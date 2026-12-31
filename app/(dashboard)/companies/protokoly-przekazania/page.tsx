'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Pencil, Plus, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { InfoTip } from '@/components/personal/info-tip'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { accountingScope } from '@/lib/tax-forms'
import {
  defaultItems,
  DIRECTION_LABEL,
  FORM_LABEL,
  type HandoverDirection,
  type HandoverItem,
} from '@/lib/office/handover'
import { todayInCountry } from '@/lib/today'

interface Handover {
  id: string
  direction: HandoverDirection
  number: string
  handover_date: string
  period_from: string | null
  period_to: string | null
  office_name: string | null
  office_person: string | null
  client_person: string | null
  items: HandoverItem[]
  notes: string | null
  status: 'draft' | 'confirmed'
  confirmed_at: string | null
}

const today = () => todayInCountry()
const pl = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')

export default function HandoversPage() {
  const { activeCompany } = useApp()
  const { currentUser } = useAuth()
  const companyId = activeCompany?.id
  const docRef = useRef<HTMLDivElement>(null)
  const [list, setList] = useState<Handover[] | null>(null)
  const [hasEmployees, setHasEmployees] = useState(false)
  const [missing, setMissing] = useState('')
  const [f, setF] = useState<Omit<Handover, 'number' | 'status' | 'confirmed_at'> | null>(null)
  const [busy, setBusy] = useState(false)
  const [printId, setPrintId] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!companyId) return
    api<{ handovers: Handover[]; hasEmployees: boolean }>(`/api/office/handovers?companyId=${companyId}`)
      .then(r => {
        setList(r.handovers)
        setHasEmployees(r.hasEmployees)
      })
      .catch(e => {
        setList([])
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) setMissing((e as Error).message)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const startNew = (direction: HandoverDirection) => {
    const scope = accountingScope(activeCompany as never)
    const books = !scope.known ? 'unknown' : scope.pelna ? 'full' : scope.ryczalt ? 'ryczalt' : 'kpir'
    setF({
      id: '',
      direction,
      handover_date: today(),
      period_from: '',
      period_to: '',
      office_name: '',
      office_person: currentUser?.name ?? '',
      client_person: '',
      items: defaultItems({ books, employees: hasEmployees }),
      notes: '',
    })
  }

  const save = async () => {
    if (!f || !companyId) return
    setBusy(true)
    try {
      await api('/api/office/handovers', {
        method: 'POST',
        body: JSON.stringify({ ...f, id: f.id || undefined, company_id: companyId }),
      })
      toast.success('Zapisano protokół')
      setF(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (h: Handover, action: 'confirm' | 'delete') => {
    if (
      action === 'confirm' &&
      !window.confirm('Potwierdzić przekazanie dokumentów? Potwierdzonego protokołu nie można już zmienić.')
    )
      return
    if (action === 'delete' && !window.confirm('Usunąć szkic protokołu?')) return
    try {
      if (action === 'delete') await api(`/api/office/handovers/${h.id}`, { method: 'DELETE' })
      else await api(`/api/office/handovers/${h.id}`, { method: 'PATCH', body: JSON.stringify({ action }) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const setItem = (i: number, patch: Partial<HandoverItem>) =>
    setF(p => (p ? { ...p, items: p.items.map((x, k) => (k === i ? { ...x, ...patch } : x)) } : p))

  if (!companyId) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę klienta.</div>
  const printed = list?.find(h => h.id === printId) ?? null
  const fromLabel = (h: Handover) => (h.direction === 'to_office' ? 'Przekazujący (klient)' : 'Przekazujący (biuro)')
  const toLabel = (h: Handover) => (h.direction === 'to_office' ? 'Przyjmujący (biuro)' : 'Przyjmujący (klient)')

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          Protokoły przekazania dokumentów
          <InfoTip icon="help" label="Co tu widać?">
            Lista dokumentów przekazanych między klientem a biurem: przy przejęciu księgowości i przy jej oddaniu.
            Protokół z podpisami obu stron chroni biuro przy sporach o to, co i kiedy zostało oddane. Widzi go biuro i
            klient.
          </InfoTip>
        </h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!!missing} onClick={() => startNew('to_office')}>
            <Plus className="mr-1.5 h-4 w-4" /> Przyjęcie (początek współpracy)
          </Button>
          <Button variant="outline" disabled={!!missing} onClick={() => startNew('to_client')}>
            <Plus className="mr-1.5 h-4 w-4" /> Wydanie (koniec współpracy)
          </Button>
        </div>
      </div>

      {missing && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {missing}
        </div>
      )}

      {f && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">{DIRECTION_LABEL[f.direction]}</CardTitle>
            <CardDescription>
              Odznacz, czego nie przekazujesz, wpisz okres i liczbę (np. segregatory, pliki) i dopisz własne pozycje.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label>Data przekazania</Label>
                <Input
                  aria-label="Data przekazania"
                  type="date"
                  value={f.handover_date}
                  onChange={e => setF({ ...f, handover_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Okres dokumentów od</Label>
                <Input
                  aria-label="Okres dokumentów od"
                  placeholder="np. 01.2024"
                  value={f.period_from ?? ''}
                  onChange={e => setF({ ...f, period_from: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>do</Label>
                <Input
                  aria-label="do"
                  placeholder="np. 12.2026"
                  value={f.period_to ?? ''}
                  onChange={e => setF({ ...f, period_to: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Biuro rachunkowe</Label>
                <Input
                  aria-label="Biuro rachunkowe"
                  placeholder="nazwa biura"
                  value={f.office_name ?? ''}
                  onChange={e => setF({ ...f, office_name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Osoba z biura</Label>
                <Input
                  aria-label="Osoba z biura"
                  value={f.office_person ?? ''}
                  onChange={e => setF({ ...f, office_person: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Osoba po stronie klienta</Label>
                <Input
                  aria-label="Osoba po stronie klienta"
                  value={f.client_person ?? ''}
                  onChange={e => setF({ ...f, client_person: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              {f.items.map((it, i) => (
                <div key={i} className="grid items-center gap-2 sm:grid-cols-[auto_1fr_120px_160px_120px_auto]">
                  <Checkbox checked={it.included} onCheckedChange={v => setItem(i, { included: !!v })} />
                  <Input value={it.name} onChange={e => setItem(i, { name: e.target.value })} />
                  <Input placeholder="okres" value={it.period} onChange={e => setItem(i, { period: e.target.value })} />
                  <Select value={it.form} onValueChange={v => setItem(i, { form: v as HandoverItem['form'] })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(FORM_LABEL) as HandoverItem['form'][]).map(k => (
                        <SelectItem key={k} value={k}>
                          {FORM_LABEL[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input placeholder="ilość" value={it.qty} onChange={e => setItem(i, { qty: e.target.value })} />
                  <Button
                    aria-label="Usuń"
                    variant="ghost"
                    size="icon"
                    onClick={() => setF({ ...f, items: f.items.filter((_, k) => k !== i) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setF({ ...f, items: [...f.items, { name: '', period: '', form: 'both', qty: '', included: true }] })
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Pozycja
              </Button>
            </div>
            <div className="space-y-1">
              <Label>Uwagi (np. braki, dokumenty do doniesienia, hasła przekazane osobno)</Label>
              <Textarea
                aria-label="Uwagi (np. braki, dokumenty do doniesienia, hasła przekazane osobno)"
                rows={2}
                value={f.notes ?? ''}
                onChange={e => setF({ ...f, notes: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setF(null)}>
                Anuluj
              </Button>
              <Button disabled={busy} onClick={save}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz protokół
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="print:hidden">
        <CardContent className="p-4">
          {list === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : list.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nie ma jeszcze protokołów dla tej firmy.</p>
          ) : (
            <div className="divide-y">
              {list.map(h => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <div className="font-medium">
                      {h.number} · {DIRECTION_LABEL[h.direction]}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {pl(h.handover_date)} · {h.items.filter(i => i.included).length} pozycji
                      {h.period_from || h.period_to ? ` · okres ${h.period_from ?? ''}–${h.period_to ?? ''}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {h.status === 'confirmed' ? (
                      <Badge className="bg-green-100 text-green-800">potwierdzony {pl(h.confirmed_at)}</Badge>
                    ) : (
                      <Badge variant="secondary">szkic</Badge>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setPrintId(printId === h.id ? null : h.id)}>
                      <Printer className="mr-1 h-4 w-4" /> Druk
                    </Button>
                    {h.status === 'draft' && (
                      <>
                        <Button size="icon" variant="ghost" title="Zmień" onClick={() => setF({ ...h })}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => act(h, 'confirm')}>
                          <CheckCircle2 className="mr-1 h-4 w-4" /> Potwierdź
                        </Button>
                        <Button size="icon" variant="ghost" title="Usuń" onClick={() => act(h, 'delete')}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {printed && (
        <div className="space-y-3">
          <div className="flex justify-end gap-2 print:hidden">
            <PrintPdfButtons target={docRef} fileName={`Protokol_${printed.number}`} />
          </div>
          <div
            ref={docRef}
            className="invoice-sheet mx-auto max-w-[210mm] bg-white p-10 text-[13px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
          >
            <div className="text-right">{pl(printed.handover_date)}</div>
            <div className="mt-4 text-center text-lg font-bold">
              PROTOKÓŁ PRZEKAZANIA DOKUMENTÓW nr {printed.number}
            </div>
            <div className="text-center text-sm">{DIRECTION_LABEL[printed.direction]}</div>
            <div className="mt-6 space-y-1">
              <div>
                <b>Klient:</b> {activeCompany?.name}
                {activeCompany?.nip ? `, NIP ${activeCompany.nip}` : ''}
              </div>
              {printed.office_name && (
                <div>
                  <b>Biuro rachunkowe:</b> {printed.office_name}
                </div>
              )}
              {(printed.period_from || printed.period_to) && (
                <div>
                  <b>Okres dokumentów:</b> {printed.period_from} – {printed.period_to}
                </div>
              )}
            </div>
            <table className="mt-6 w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-neutral-400 text-left">
                  <th className="w-8 py-1.5">Lp.</th>
                  <th className="py-1.5">Dokument</th>
                  <th className="py-1.5">Okres</th>
                  <th className="py-1.5">Forma</th>
                  <th className="py-1.5">Ilość</th>
                </tr>
              </thead>
              <tbody>
                {printed.items
                  .filter(i => i.included)
                  .map((it, i) => (
                    <tr key={i} className="border-b border-neutral-200 align-top">
                      <td className="py-1.5">{i + 1}</td>
                      <td className="py-1.5">{it.name}</td>
                      <td className="py-1.5">{it.period}</td>
                      <td className="py-1.5">{FORM_LABEL[it.form]}</td>
                      <td className="py-1.5">{it.qty}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {printed.notes && <div className="mt-4 whitespace-pre-line">Uwagi: {printed.notes}</div>}
            <div className="mt-4 text-xs text-neutral-600">
              Strona przyjmująca potwierdza odbiór dokumentów wymienionych powyżej, bez sprawdzania ich treści
              merytorycznej. Hasła i dane dostępowe nie są wpisywane do protokołu.
            </div>
            <div className="mt-16 grid grid-cols-2 gap-10 text-center text-xs text-neutral-500">
              <div className="border-t border-neutral-400 pt-1">
                {fromLabel(printed)}
                <br />
                {printed.direction === 'to_office' ? printed.client_person : printed.office_person}
              </div>
              <div className="border-t border-neutral-400 pt-1">
                {toLabel(printed)}
                <br />
                {printed.direction === 'to_office' ? printed.office_person : printed.client_person}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
