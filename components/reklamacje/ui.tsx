'use client'

import { useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { selectCls } from '@/components/zlecenia/ui'
import {
  BASES,
  BASIS_LABEL,
  deadlineText,
  REMEDIES,
  REMEDY_LABEL,
  STATUS_LABEL,
  type ComplaintBasis,
  type ComplaintStatus,
  type Deadline,
} from '@/lib/complaints/core'

/** Pola zgłoszenia (te same nazwy co w /api/reklamacje). */
export interface ComplaintForm {
  basis: ComplaintBasis
  product: string
  serial: string
  purchase_doc: string
  purchased_on: string
  guarantee_until: string
  description: string
  demand: string
  received_on: string
  customer_name: string
  customer_phone: string
  customer_email: string
  customer_nip: string
  customer_address: string
}

export const EMPTY_COMPLAINT: ComplaintForm = {
  basis: 'consumer',
  product: '',
  serial: '',
  purchase_doc: '',
  purchased_on: '',
  guarantee_until: '',
  description: '',
  demand: '',
  received_on: '',
  customer_name: '',
  customer_phone: '',
  customer_email: '',
  customer_nip: '',
  customer_address: '',
}

const TONE: Record<ComplaintStatus, string> = {
  new: 'bg-sky-100 text-sky-900',
  review: 'bg-blue-100 text-blue-900',
  supplier: 'bg-amber-100 text-amber-900',
  accepted: 'bg-emerald-100 text-emerald-900',
  rejected: 'bg-slate-100 text-slate-900',
  closed: 'bg-muted text-muted-foreground',
}

export function ComplaintBadge({ status }: { status: ComplaintStatus }) {
  return (
    <Badge variant="secondary" className={TONE[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  )
}

export function DeadlineText({ d, basis }: { d: Deadline; basis: ComplaintBasis }) {
  const tone =
    d.state === 'overdue' || d.state === 'answered_late'
      ? 'text-destructive'
      : d.state === 'soon'
        ? 'text-amber-700'
        : 'text-muted-foreground'
  return <span className={tone}>{deadlineText(d, basis)}</span>
}

export function RemedySelect(p: {
  id: string
  label: string
  empty: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={p.id}>{p.label}</Label>
      <select id={p.id} className={selectCls} value={p.value} onChange={e => p.onChange(e.target.value)}>
        <option value="">{p.empty}</option>
        {REMEDIES.map(r => (
          <option key={r} value={r}>
            {REMEDY_LABEL[r]}
          </option>
        ))}
      </select>
    </div>
  )
}

type Hint = { found: false } | { found: true; products: string[]; fill: Partial<ComplaintForm> }

export function ComplaintFields({
  companyId,
  value,
  onChange,
}: {
  companyId: string
  value: ComplaintForm
  onChange: (v: ComplaintForm) => void
}) {
  const [products, setProducts] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const input = (k: keyof ComplaintForm, label: string, extra?: { type?: string; list?: string }) => (
    <div className="space-y-1">
      <Label htmlFor={`rk-${k}`}>{label}</Label>
      <Input
        id={`rk-${k}`}
        type={extra?.type}
        list={extra?.list}
        value={value[k]}
        onChange={e => onChange({ ...value, [k]: e.target.value })}
      />
    </div>
  )
  async function fromInvoice() {
    setBusy(true)
    try {
      const q = new URLSearchParams({ company_id: companyId, faktura: value.purchase_doc.trim() })
      const r = await api<Hint>(`/api/reklamacje?${q}`)
      if (!r.found) toast.info('Nie ma w MiSK faktury o tym numerze. Wpisz dane ręcznie.')
      else {
        setProducts(r.products)
        // Tylko puste pola: tego, co ktoś już wpisał, nie nadpisujemy
        const next = { ...value }
        for (const [k, v] of Object.entries(r.fill) as [Exclude<keyof ComplaintForm, 'basis'>, string][])
          if (!next[k]) next[k] = v
        if (!next.product && r.products.length === 1) next.product = r.products[0]
        onChange(next)
        toast.success('Uzupełniono dane z faktury.')
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="rk-basis">Podstawa reklamacji</Label>
          <select
            id="rk-basis"
            className={selectCls}
            value={value.basis}
            onChange={e => onChange({ ...value, basis: e.target.value as ComplaintBasis })}
          >
            {BASES.map(b => (
              <option key={b} value={b}>
                {BASIS_LABEL[b]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="rk-purchase_doc">Numer faktury albo paragonu</Label>
          <div className="flex gap-2">
            <Input
              id="rk-purchase_doc"
              value={value.purchase_doc}
              onChange={e => onChange({ ...value, purchase_doc: e.target.value })}
            />
            <Button type="button" variant="outline" disabled={busy || !value.purchase_doc.trim()} onClick={fromInvoice}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Search className="mr-1 h-4 w-4" />} Uzupełnij
              z faktury
            </Button>
          </div>
        </div>
        {input('product', 'Reklamowany towar', { list: 'rk-products' })}
        <datalist id="rk-products">
          {products.map(p => (
            <option key={p} value={p} />
          ))}
        </datalist>
        {input('serial', 'Numer seryjny')}
        {input('purchased_on', 'Data zakupu', { type: 'date' })}
        {input('received_on', 'Data otrzymania reklamacji', { type: 'date' })}
        {input('guarantee_until', 'Gwarancja do', { type: 'date' })}
        <RemedySelect
          id="rk-demand"
          label="Czego żąda klient"
          empty="nie podał"
          value={value.demand}
          onChange={demand => onChange({ ...value, demand })}
        />
        <div className="space-y-1 sm:col-span-3">
          <Label htmlFor="rk-description">Opis wady</Label>
          <Textarea
            id="rk-description"
            rows={3}
            value={value.description}
            onChange={e => onChange({ ...value, description: e.target.value })}
          />
        </div>
      </div>
      <p className="text-sm font-medium">Klient</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {input('customer_name', 'Imię i nazwisko albo firma')}
        {input('customer_phone', 'Telefon')}
        {input('customer_email', 'E-mail')}
        {input('customer_address', 'Adres')}
        {input('customer_nip', 'NIP (gdy kupiła firma)')}
      </div>
    </div>
  )
}
