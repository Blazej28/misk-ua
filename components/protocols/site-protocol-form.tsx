'use client'

import { useMemo, useState } from 'react'
import { Eye, Loader2, Plus, Save, Send, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cleanItem, fmtMoney, protocolNet, SITE_PROTOCOL_UNITS, type SiteProtocolItem } from '@/lib/invoicing/site-protocols'
import { SiteProtocolDocument } from './site-protocol-document'

export interface SiteProtocolFormValues {
  protocol_date: string
  site: string
  contract_number: string
  period_from: string
  period_to: string
  client_name: string
  client_nip: string
  client_address: string
  client_representative: string
  contractor_name: string
  contractor_nip: string
  contractor_representative: string
  notes: string
  items: { name: string; unit: string; quantity: string; unit_price: string }[]
}

const today = () => new Date().toISOString().slice(0, 10)

export function emptyProtocolForm(prefill: Partial<Record<keyof SiteProtocolFormValues, unknown>> = {}): SiteProtocolFormValues {
  const s = (k: keyof SiteProtocolFormValues, d = '') => (typeof prefill[k] === 'string' ? (prefill[k] as string) : d)
  const items = Array.isArray(prefill.items)
    ? (prefill.items as SiteProtocolItem[]).map(i => ({ name: i.name, unit: i.unit, quantity: String(i.quantity).replace('.', ','), unit_price: String(i.unit_price).replace('.', ',') }))
    : []
  return {
    protocol_date: s('protocol_date', today()),
    site: s('site'),
    contract_number: s('contract_number'),
    period_from: s('period_from'),
    period_to: s('period_to', today()),
    client_name: s('client_name'),
    client_nip: s('client_nip'),
    client_address: s('client_address'),
    client_representative: s('client_representative'),
    contractor_name: s('contractor_name'),
    contractor_nip: s('contractor_nip'),
    contractor_representative: s('contractor_representative'),
    notes: s('notes'),
    items: items.length ? items : [{ name: '', unit: 'm2', quantity: '', unit_price: '' }],
  }
}

/** Dane do wysłania w API (pozycje policzone tak samo jak na serwerze). */
export function protocolPayload(v: SiteProtocolFormValues) {
  const items = v.items.map(i => cleanItem({ name: i.name, unit: i.unit, quantity: i.quantity, unit_price: i.unit_price })).filter((i): i is SiteProtocolItem => !!i)
  return {
    ...v,
    period_from: v.period_from || null,
    period_to: v.period_to || null,
    items,
  }
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <Label>{label}</Label>
      {children}
    </div>
  )
}

/** Formularz protokołu odbioru robót (wzór: budowa, umowa, strony, okres, prace z obmiarem). */
export function SiteProtocolForm({
  initial,
  number,
  busy,
  onSave,
  canSubmit = true,
}: {
  initial: SiteProtocolFormValues
  number?: string
  busy: boolean
  onSave: (values: SiteProtocolFormValues, submit: boolean) => void
  canSubmit?: boolean
}) {
  const [v, setV] = useState<SiteProtocolFormValues>(initial)
  const [preview, setPreview] = useState(false)
  const set = (k: keyof SiteProtocolFormValues, val: string) => setV(prev => ({ ...prev, [k]: val }))
  const setItem = (i: number, k: keyof SiteProtocolFormValues['items'][number], val: string) =>
    setV(prev => ({ ...prev, items: prev.items.map((it, j) => (j === i ? { ...it, [k]: val } : it)) }))
  const payload = useMemo(() => protocolPayload(v), [v])
  const total = protocolNet(payload.items)

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Budowa i okres</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Budowa">
            <Input value={v.site} onChange={e => set('site', e.target.value)} placeholder="np. Osiedle Słoneczne" />
          </Field>
          <Field label="Umowa nr">
            <Input value={v.contract_number} onChange={e => set('contract_number', e.target.value)} placeholder="np. 12/2026" />
          </Field>
          <Field label="Data sporządzenia">
            <Input type="date" value={v.protocol_date} onChange={e => set('protocol_date', e.target.value)} />
          </Field>
          <Field label="Prace od">
            <Input type="date" value={v.period_from} onChange={e => set('period_from', e.target.value)} />
          </Field>
          <Field label="Prace do">
            <Input type="date" value={v.period_to} onChange={e => set('period_to', e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Zleceniodawca (nabywca faktury)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label="Nazwa" className="sm:col-span-2">
              <Input value={v.client_name} onChange={e => set('client_name', e.target.value)} />
            </Field>
            <Field label="NIP">
              <Input value={v.client_nip} onChange={e => set('client_nip', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Przedstawiciel">
              <Input value={v.client_representative} onChange={e => set('client_representative', e.target.value)} />
            </Field>
            <Field label="Adres" className="sm:col-span-2">
              <Input value={v.client_address} onChange={e => set('client_address', e.target.value)} />
            </Field>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Wykonawca (wystawia fakturę)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label="Nazwa" className="sm:col-span-2">
              <Input value={v.contractor_name} onChange={e => set('contractor_name', e.target.value)} />
            </Field>
            <Field label="NIP">
              <Input value={v.contractor_nip} onChange={e => set('contractor_nip', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="W imieniu działa">
              <Input value={v.contractor_representative} onChange={e => set('contractor_representative', e.target.value)} />
            </Field>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Wykonane prace</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {v.items.map((it, i) => {
            const line = cleanItem(it)
            return (
              <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2 sm:border-0 sm:p-0">
                <Field label={i === 0 ? 'Nazwa elementu, robót' : ''} className="col-span-12 sm:col-span-5">
                  <Input value={it.name} onChange={e => setItem(i, 'name', e.target.value)} placeholder="np. malowanie mieszkań na gotowo" />
                </Field>
                <Field label={i === 0 ? 'Jedn.' : ''} className="col-span-3 sm:col-span-1">
                  <Input list="site-protocol-units" value={it.unit} onChange={e => setItem(i, 'unit', e.target.value)} />
                </Field>
                <Field label={i === 0 ? 'Ilość' : ''} className="col-span-3 sm:col-span-2">
                  <Input value={it.quantity} inputMode="decimal" onChange={e => setItem(i, 'quantity', e.target.value)} placeholder="1" />
                </Field>
                <Field label={i === 0 ? 'Stawka netto' : ''} className="col-span-3 sm:col-span-2">
                  <Input value={it.unit_price} inputMode="decimal" onChange={e => setItem(i, 'unit_price', e.target.value)} placeholder="0,00" />
                </Field>
                <div className="col-span-2 flex h-9 items-center justify-end gap-1 sm:col-span-2">
                  <span className="truncate text-right text-sm tabular-nums">{line ? fmtMoney(line.net) : ''}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label="Usuń pozycję"
                    onClick={() => setV(prev => ({ ...prev, items: prev.items.length > 1 ? prev.items.filter((_, j) => j !== i) : [{ name: '', unit: 'm2', quantity: '', unit_price: '' }] }))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )
          })}
          <datalist id="site-protocol-units">
            {SITE_PROTOCOL_UNITS.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setV(prev => ({ ...prev, items: [...prev.items, { name: '', unit: 'm2', quantity: '', unit_price: '' }] }))}>
              <Plus className="mr-1.5 h-4 w-4" /> Dodaj pracę
            </Button>
            <div className="text-sm">
              Wartość netto: <span className="text-base font-semibold tabular-nums">{fmtMoney(total)} zł</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <Field label="Uwagi (opcjonalnie)">
            <Textarea rows={3} value={v.notes} onChange={e => set('notes', e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setPreview(true)}>
          <Eye className="mr-1.5 h-4 w-4" /> Podgląd
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => onSave(v, false)}>
          {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Zapisz szkic
        </Button>
        {canSubmit && (
          <Button type="button" disabled={busy} onClick={() => onSave(v, true)}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Wyślij do zatwierdzenia
          </Button>
        )}
      </div>

      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Podgląd protokołu</DialogTitle>
          </DialogHeader>
          <SiteProtocolDocument
            p={{
              ...payload,
              number: number ?? '(nadany po zapisaniu)',
              site: v.site || null,
              contract_number: v.contract_number || null,
              client_name: v.client_name || null,
              client_nip: v.client_nip || null,
              client_address: v.client_address || null,
              client_representative: v.client_representative || null,
              contractor_name: v.contractor_name || null,
              contractor_nip: v.contractor_nip || null,
              contractor_representative: v.contractor_representative || null,
              notes: v.notes || null,
              net_total: total,
            }}
            className="border"
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
